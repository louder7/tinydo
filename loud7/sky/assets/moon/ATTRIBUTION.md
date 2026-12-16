# 月面贴图来源与署名

`sky/images/moon.png` 由本目录的 `build_texture.py` 生成，生成后进小程序包。
本目录下的源文件（卫星影像与脚本）**只用于构建**，已被 `project.config.json`
的 `packOptions.ignore` 排除，不占包体积。

## 数据来源

- **色彩图** `lroc_color_2k.jpg`（2048×1024）
  NASA Scientific Visualization Studio, "CGI Moon Kit", ID 4720,
  https://svs.gsfc.nasa.gov/4720 ，作者 Ernie Wright。
  由 LRO（月球勘测轨道飞行器）LROC 宽角相机 10 万余张影像拼合的
  Hapke 归一化彩色镶嵌图，经白平衡与伽马校正以贴近人眼观感。
- **高程图** `ldem_4_uint.tif`（1440×720，uint16，单位半米，偏移 +20000）
  同一页面，来自 LOLA（月球轨道激光测高仪）团队。

## 授权

NASA 影像属美国政府作品，通常可自由使用，**SVS 要求署名**：

> Please give credit for this item to: NASA's Scientific Visualization Studio

本工具在页面页脚与这份文件中注明来源。若未来把月面用于对外展示的
独立页面，页脚须保留「月面影像：NASA Scientific Visualization Studio」。

## 处理流程（build_texture.py）

1. 等距圆柱投影 → 正射投影重采样（这才是从地球看月亮的视角）；
2. 用 LOLA 高程图烘焙地形阴影，光照方向固定偏左上，强度压低，
   只作质感不做假阴影；
3. 盘外填洋红，量化到 192 色调色板，洋红索引声明为 PNG tRNS 透明。

重新生成：`python3 sky/assets/moon/build_texture.py 320`
（需要 Pillow + numpy，输出约 33 KB）
