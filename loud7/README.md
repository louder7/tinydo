# 小事一下小程序源码

[项目首页和麻将计分器调用示例](../README.md)

在微信开发者工具中导入此目录。`project.config.json` 使用游客 AppID，`config/cloud.js` 留空。该公开版含原生小程序前端、离线麻将示例、本地结算和天象计算。使用云端功能时，需要自己的微信小程序 AppID、云环境和相应的服务端接口。

潮汐数据从随附站点文件生成。如需更新，编辑 `tests/sky/fixtures/tide/` 后运行 `npm run build:tide`。
