# 小事一下 TinyDo

小事一下是一个已上线的微信小程序，把旅行分账、贵州捉鸡麻将计分、卡路里记录和天象海况放在一起。

## 想试一下？

打开微信，在顶部搜索 **小事一下**，切到「小程序」，打开同名结果。

## 有哪些工具？

- **旅行分账**：和同行的人一起记账，按币种分摊，结束时看谁该转给谁。
- **捉鸡计分**：四人开桌，按自己的桌规逐局记分，随时查看每笔得失和累计净分。
- **卡路里记录**：搜索食物按重量估算热量，也可以直接输入热量，按餐记录、按天回看。
- **天象海况**：按城市查看日出日落、暮光、月相、流星雨，以及附近站点的潮汐预测。潮汐仅供日常参考。

底部的**日历**把旅行行程、账务、牌局和饮食记录按日期汇总，点开当天就能回到对应的工具。

## 复用业务逻辑

<details>
<summary>捉鸡计分的调用示例</summary>

[scorer.js](loud7/mahjong/utils/scorer.js) 和同目录的 [rule_profile.js](loud7/mahjong/utils/rule_profile.js) 是两个无第三方依赖的 CommonJS 文件。保留这两个文件的相对位置即可在 Node.js 或微信小程序中调用，无需 AppID 或云环境。

```js
const { scoreRound } = require('./loud7/mahjong/utils/scorer.js');

const result = scoreRound({
  players: ['A', 'B', 'C', 'D'],
  outcome: { type: 'zimo', winnerId: 'A' }
});

if (!result.ok) throw new Error(result.errors.join('；'));

console.log(result.net);     // { A: 30, B: -10, C: -10, D: -10 }
console.log(result.transfers); // B、C、D 各付 A 10 分
```

传入四位玩家和一局结果，可以附带牌型、杠、鸡、听牌和报听等事实。返回值包含逐笔得失、四家净分、零和检查和警告。传入 `rule` 可调整桌规分值，省略时使用项目默认档案。调用者负责识别牌型和判断可否胡牌，计分器根据已录入的事实进行结算。各地桌规不同，接入前请核对采用的规则。

- [桌规与逐笔结算样例](loud7/docs/mahjong/贵州捉鸡麻将计分规则.md)
- [输入字段、结算顺序与边界情况](loud7/docs/mahjong/麻将计分小程序开发交接.md)
- [默认分值与自定义规则档案](loud7/docs/mahjong/规则档案.md)

</details>

## 源码导览

| 目录 | 可以从这里了解 |
| --- | --- |
| [loud7/mahjong/](loud7/mahjong/) | 捉鸡计分引擎、示例桌、开桌和逐局录入界面 |
| [loud7/ezaa/](loud7/ezaa/) | 旅行分账界面、账目分类、多币种分摊和结算逻辑 |
| [loud7/food/](loud7/food/) | 饮食记录界面、食物搜索、热量换算和手动录入 |
| [loud7/sky/](loud7/sky/) | 天象与海况界面、日月计算、潮汐和流星雨 |
| [loud7/pages/](loud7/pages/) | 首页、日历、当日详情和个人中心 |

使用微信开发者工具导入 `loud7/`，可查看前端页面和离线示例。这个仓库提供前端与本地业务逻辑。联机牌桌、旅行同步、餐食保存和在线天气需要接入你自己的后端。仓库内的营养库仅保留可公开的估算值与 USDA 公共数据，其他食物可以手动输入热量。

## 许可证

本项目原创代码与文档采用 [MIT 许可证](LICENSE)。第三方组件、数据和图像按各自条款使用，见[第三方声明](THIRD_PARTY_NOTICES.md)。应用名称、标识和插画不在本项目 MIT 授权范围内。
