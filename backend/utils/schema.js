// Small compatibility layer: only constants controlled by our own code are passed as table names.
const db=require('../config/db');
const allowed=new Set(['users','plans','coaches','equipment','locations','products','categories','memberships','attendance','coach_requests','physical_card_requests','coach_applications','contact_messages','orders','order_items','payments']);
async function columns(table,connection=db){if(!allowed.has(table))throw Error('Table not allowed');const [rows]=await connection.query(`SHOW COLUMNS FROM \`${table}\``);return rows;}
function col(rows,...choices){return choices.find(s=>rows.some(c=>c.Field===s))||null;}
function item(rows,field){return rows.find(x=>x.Field===field);}
function enumOptions(rows,field){const t=item(rows,field)?.Type||'';return [...t.matchAll(/'([^']+)'/g)].map(x=>x[1]);}
function chooseEnum(rows,field,preferred){const options=enumOptions(rows,field);return preferred.find(v=>options.includes(v))||options[0]||null;}
async function insert(table,values,connection=db){const names=Object.keys(values).filter(k=>values[k]!==undefined);if(!allowed.has(table)||!names.length)throw Error('Invalid insert');if(names.some(k=>!/^[a-z_]+$/.test(k)))throw Error('Invalid column');const sql=`INSERT INTO \`${table}\` (${names.map(k=>`\`${k}\``).join(',')}) VALUES (${names.map(()=>'?').join(',')})`;const [r]=await connection.execute(sql,names.map(k=>values[k]));return r;}
module.exports={columns,col,chooseEnum,enumOptions,insert};
