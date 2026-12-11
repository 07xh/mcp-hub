import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { reshapeTimetable } from "../src/tools/lines.js";

const line = {
  lineId: "line-1",
  name: "测试公交",
  direction: 0,
  startSn: "起点站",
  endSn: "终点站",
};

function block(times: string[]) {
  return {
    depTitle: "首站发车预测",
    timetable: [{
      fTime: times[0] ?? "",
      eTime: times[times.length - 1] ?? "",
      depInterval: 15,
      schedules: times.map((time) => ({ time })),
    }],
  };
}

describe("Chelaile timetable parsing", () => {
  it("reads the nested timetable.timetable structure", () => {
    const result = reshapeTimetable({
      line,
      timeTableType: 1,
      timetable: block(["06:30", "06:45", "07:00"]),
    }, "06:30");

    assert.deepEqual(result.firstStopDepartures, ["06:30", "06:45", "07:00"]);
    assert.equal(result.timetable?.length, 1);
    assert.equal(result.nextDeparture, "06:45");
    assert.equal(result.nextDepartureSource, "today-prediction");
  });

  it("falls back to yesterday's full-day actual departures after today's rolling window", () => {
    const result = reshapeTimetable({
      line,
      timeTableType: 1,
      timetable: block(["06:00", "17:30"]),
      yesterdayTimetable: block(["06:00", "20:00", "21:00"]),
      beforeYesterdayTimetable: block(["06:00", "19:00"]),
    }, "19:10");

    assert.equal(result.lastPredictedDeparture, "17:30");
    assert.equal(result.nextDeparture, "20:00");
    assert.equal(result.nextDepartureSource, "yesterday-actual");
    assert.deepEqual(result.yesterdayDepartures, ["06:00", "20:00", "21:00"]);
  });

  it("falls back to the day-before-yesterday schedule when yesterday has no later trip", () => {
    const result = reshapeTimetable({
      line,
      timeTableType: 1,
      timetable: block(["06:00"]),
      yesterdayTimetable: block(["06:00", "18:00"]),
      beforeYesterdayTimetable: block(["06:00", "19:30"]),
    }, "19:10");

    assert.equal(result.nextDeparture, "19:30");
    assert.equal(result.nextDepartureSource, "day-before-actual");
  });

  it("treats at_time as strictly later than the requested minute", () => {
    const result = reshapeTimetable({
      line,
      timeTableType: 1,
      timetable: block(["19:10", "19:15"]),
      yesterdayTimetable: block(["19:10", "19:20"]),
    }, "19:10");

    assert.equal(result.nextDeparture, "19:15");
    assert.equal(result.nextDepartureSource, "today-prediction");
  });

  it("does not invent a departure when all returned windows have ended", () => {
    const result = reshapeTimetable({
      line,
      timeTableType: 1,
      timetable: block(["06:00", "18:00"]),
      yesterdayTimetable: block(["06:00", "18:00"]),
      beforeYesterdayTimetable: block(["06:00", "18:00"]),
    }, "22:00");

    assert.equal(result.nextDeparture, undefined);
    assert.equal(result.nextDepartureSource, undefined);
  });

  it("filters malformed times and explains interval-only lines", () => {
    const scheduled = reshapeTimetable({
      line,
      timeTableType: 1,
      timetable: block(["7:30", "07:30", "24:00", "08:00", "08:60", "bad"]),
    }, "07:00");

    assert.deepEqual(scheduled.firstStopDepartures, ["07:30", "08:00"]);

    const interval = reshapeTimetable({
      line,
      timeTableType: 2,
      timetable: null,
    }, "19:10");

    assert.equal(interval.mode, "interval");
    assert.match(interval.note ?? "", /fixed headway/);
    assert.equal(interval.nextDeparture, undefined);
  });
});
