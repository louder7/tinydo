// 从 tests/sky/fixtures/tide/*.json 生成 sky/data/tide_stations.js。
// 原始数据：TICON-4（Hart-Davis, Dettmering, Seitz 2025，CC BY 4.0），
// 经 slackwater-database（openwatersio，MIT 代码）转载与整编。
// 生成文件禁止手改；修改站点请改 fixtures 后运行 `npm run build:tide`。
// 用法：node tests/sky/build_tide_stations.js
const fs = require('fs');
const path = require('path');

const FIXTURE_DIR = path.join(__dirname, 'fixtures', 'tide');
const OUT_FILE = path.join(__dirname, '..', '..', 'sky', 'data', 'tide_stations.js');

// 站点中文名与所属省级行政区（来源站点英文名 → 用户可见名）。
// 其余元数据（坐标、分潮、基准面）一律取自 fixture 本身。
const NAMES = {
  dalian: ['大连', '辽宁'],
  laohutan: ['老铁山', '辽宁'],
  lianyungang: ['连云港', '江苏'],
  lusi: ['吕四', '江苏'],
  shijiusuo: ['石臼所', '山东'],
  kanmen: ['坎门', '浙江'],
  xiamen: ['厦门', '福建'],
  shanwei: ['汕尾', '广东'],
  zhapo: ['闸坡', '广东'],
  beihai: ['北海', '广西'],
  dongfang: ['东方', '海南'],
  haikou: ['海口', '海南'],
  hong_kong: ['香港', '香港'],
  keelung: ['基隆', '台湾'],
  kaohsiung: ['高雄', '台湾']
};

const r2 = function (v) { return Math.round(v * 100) / 100; };
const r4 = function (v) { return Math.round(v * 10000) / 10000; };

function build() {
  const files = fs.readdirSync(FIXTURE_DIR).filter(function (f) { return f.endsWith('.json'); }).sort();
  if (!files.length) throw new Error('fixtures/tide 下没有站点 JSON');
  const stations = [];
  for (const f of files) {
    const st = JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8'));
    const id = f.replace(/\.json$/, '').split('-')[0];
    const named = NAMES[id];
    if (!named) throw new Error('fixture ' + f + ' 缺少中文名映射，请补 NAMES');
    const cons = st.harmonic_constituents.map(function (c) {
      return [c.name, Math.round(c.amplitude * 10000) / 10000, Math.round(c.phase * 100) / 100];
    });
    // 引擎以平均海面（MSL）为零；给出理论边界（LAT/HAT 相对 MSL）供合理性校验。
    stations.push({
      id: id,
      n: named[0],
      p: named[1],
      lat: r4(st.latitude),
      lon: r4(st.longitude),
      lo: r2(st.datums.LAT - st.datums.MSL),
      hi: r2(st.datums.HAT - st.datums.MSL),
      cons: cons
    });
  }
  const header = [
    '// 本文件由 tests/sky/build_tide_stations.js 生成 —— 禁止手改。',
    '// 数据：TICON-4（CC BY 4.0）via slackwater-database；分潮以平均海面为零，高度单位米。',
    '// 修改站点请编辑 tests/sky/fixtures/tide/ 后运行 `npm run build:tide`。',
    ''
  ].join('\n');
  const body = 'module.exports = {\n  SOURCE_NOTE: \'TICON-4 (Hart-Davis, Dettmering, Seitz 2025), CC BY 4.0, via openwatersio/slackwater-database\',\n  STATIONS: ' +
    JSON.stringify(stations, null, 0).replace(/\],\[/g, '],\n    [') + '\n};\n';
  const out = header + body;
  fs.writeFileSync(OUT_FILE, out);
  const kb = (fs.statSync(OUT_FILE).size / 1024).toFixed(1);
  console.log('build_tide_stations: ' + stations.length + ' 站 → sky/data/tide_stations.js (' + kb + ' KB)');
  if (fs.statSync(OUT_FILE).size > 30 * 1024) throw new Error('站点表超过 30KB 预算，需要裁剪');
}

build();
