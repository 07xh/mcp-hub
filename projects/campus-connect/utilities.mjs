import {queryWithSession} from './ykt-session.mjs';
import {CampusError} from './shared.mjs';

function check(ok, message='一卡通返回格式异常，无法确认结果。'){
  if (!ok) throw new CampusError(message);
}
function number(v){
  check(/^-?\d+(\.\d+)?$/.test(String(v)) && Number.isFinite(Number(v)));
  return Number(v);
}
function date(s){
  check(/^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().startsWith(s),'日期须为有效的 YYYY-MM-DD。');
}
const cardTradeTypes = {all: '1,2,3', consume: '1', recharge: '2', subsidy: '3'};
export const utilityToolNames = ['get_dorm_electricity', 'list_water_trades', 'get_card_balance', 'list_card_trades'];

export async function utilities(name,a,env,userId,fetcher){
  check(userId && userId===env.YKT_USER_ID && env.YKT_TOKEN,'请先为本人配置独立的一卡通授权。');
  check(utilityToolNames.includes(name));
  const power=name==='get_dorm_electricity';
  const balance=name==='get_card_balance';
  const cardTrades=name==='list_card_trades';
  let body;
  if(power){
    try { body=JSON.parse(env.YKT_ROOM_JSON); } catch {}
    const keys='utilityType bigArea area building unit level room subArea appId'.split(' ');
    check(body && keys.every(k=>typeof body[k]==='string') && Object.keys(body).length===keys.length,'请先配置本人宿舍。');
  }else if(balance){
    body={};
  }else if(cardTrades){
    date(a.fromDate);
    date(a.toDate);
    check(a.fromDate<=a.toDate,'起始日期不能晚于结束日期。');
    const typeKey=a.tradeType??'all';
    check(Object.hasOwn(cardTradeTypes,typeKey),'消费类型无效。');
    body={pageSize:'30',tradeType:cardTradeTypes[typeKey],fromDate:a.fromDate,toDate:a.toDate,pageNo:a.pageNo??0};
  }else{
    date(a.fromDate);
    date(a.toDate);
    check(a.fromDate<=a.toDate,'起始日期不能晚于结束日期。');
    body={fromDate:a.fromDate,toDate:a.toDate,pageNo:a.pageNo??0,pageSize:20};
  }
  const headers={'Content-Type':'application/json',transactionId:crypto.randomUUID(),'V8-Language':'zh-CN'};
  if(env.YKT_TICKET) headers.Cookie='my_client_ticket='+env.YKT_TICKET;
  let result;
  try{
    const path=power?'utilities/account':balance?'recharge/config':cardTrades?'user/tradeList':'water/tradeList';
    const r=await queryWithSession(env,fetcher,token=>fetcher('https://mobile-ykt.ncwu.edu.cn/server/'+path,{
      method:'POST',headers:{...headers,Authorization:token},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(10000)
    }));
    if(r.status===401 || r.status===403) throw new CampusError('一卡通授权已失效或被拒绝，请通过公众号重新授权。','session_expired');
    check(r.ok,'一卡通服务暂不可用，请稍后重试。');
    result=await r.json();
  }catch(error){
    if(error instanceof CampusError) throw error;
    throw new CampusError('一卡通网络异常或响应无法解析，请稍后重试。');
  }
  check(result?.success===true && result.resultData!=null,'一卡通查询失败，请检查网络及公众号授权是否过期。');
  const d=result.resultData;
  if(power){
    check(Array.isArray(d.templateList));
    const field=(name,unit)=>d.templateList.find(t=>t.name===name && t.unit===unit && t.show===true)?.value;
    const remaining_kwh=number(field('剩余电量','度'));
    const rate=field('电价','元/度');
    if(rate==null || rate==='') return {remaining_kwh};
    const yuan_per_kwh=number(rate);
    return {remaining_kwh,yuan_per_kwh,estimated_value_yuan:Number((remaining_kwh*yuan_per_kwh).toFixed(2))};
  }
  if(balance){
    return {balance_yuan:number(d.balance)};
  }
  if(cardTrades){
    check(Array.isArray(d));
    const records=d.map(row=>{
      check(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row?.date));
      return {
        date:row.date,
        merchant:typeof row.merchantName==='string' ? row.merchantName.trim() : '',
        summary:typeof row.summary==='string' ? row.summary.trim() : '',
        amt:number(row.amt),
        is_refund:row.isRefund==='1',
      };
    });
    const page=body.pageNo;
    return {records,page,next_page:records.length===30?page+1:null,trade_type:a.tradeType??'all'};
  }
  const total=number(d.totalSize);
  check(Number.isSafeInteger(total) && total>=0);
  const list=d.list===null && total===0 ? [] : d.list;
  check(Array.isArray(list));
  const page=number(d.pageNo),pages=number(d.totalPage);
  check(page===body.pageNo && Number.isInteger(pages) && pages>=0);
  check(pages===Math.ceil(total/body.pageSize) && page<Math.max(pages,1) &&
    list.length===Math.min(body.pageSize,total-page*body.pageSize),'用水记录分页不完整，请重新查询。');
  const records=list.map(row=>{
    check(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(row?.date));
    return {date:row.date,amt:number(row.amt)};
  });
  return {records,page,next_page:page+1<pages?page+1:null,total_records:total};
}
