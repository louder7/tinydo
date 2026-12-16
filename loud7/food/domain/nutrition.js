'use strict';

// 公开版搜索库：项目自编估算值与 USDA FoodData Central 公共数据。
// 各项为每 100g 可食部的估算值。食物未收录时可手动录入热量。
var CURATED = {
  '京酱肉丝': { kcal: 200, p: 14.0, f: 12.0, c: 9.0, sugar: 5.0, fiber: 0.8, sodium: 420 },
  '全麦面包': { kcal: 250, p: 9.0, f: 3.0, c: 48.0, sugar: 5.0, fiber: 6.0, sodium: 350 },
  '关东煮': { kcal: 60, p: 5.0, f: 2.5, c: 4.0, sugar: 1.0, fiber: 0.5, sodium: 500 },
  '冒菜': { kcal: 100, p: 6.0, f: 5.0, c: 8.0, sugar: 1.5, fiber: 1.5, sodium: 650 },
  '冰淇淋': { kcal: 130, p: 3.0, f: 5.0, c: 18.0, sugar: 16.0, fiber: 0.0, sodium: 50 },
  '凉皮': { kcal: 130, p: 3.0, f: 1.0, c: 28.0, sugar: 0.3, fiber: 1.0, sodium: 200 },
  '凉面': { kcal: 140, p: 5.0, f: 3.0, c: 24.0, sugar: 1.0, fiber: 1.2, sodium: 300 },
  '包子(猪肉)': { kcal: 220, p: 10.0, f: 9.0, c: 25.0, sugar: 0.8, fiber: 1.2, sodium: 300 },
  '卤肉饭': { kcal: 200, p: 9.0, f: 9.0, c: 22.0, sugar: 1.0, fiber: 0.8, sodium: 450 },
  '可乐': { kcal: 43, p: 0.0, f: 0.0, c: 11.0, sugar: 11.0, fiber: 0.0, sodium: 4 },
  '可乐鸡翅': { kcal: 220, p: 13.0, f: 12.0, c: 12.0, sugar: 9.0, fiber: 0.0, sodium: 350 },
  '咖啡(黑)': { kcal: 2, p: 0.1, f: 0.0, c: 0.3, sugar: 0.0, fiber: 0.0, sodium: 2 },
  '啤酒': { kcal: 43, p: 0.5, f: 0.0, c: 3.6, sugar: 0.0, fiber: 0.0, sodium: 4 },
  '回锅肉': { kcal: 330, p: 12.0, f: 28.0, c: 5.0, sugar: 1.5, fiber: 0.8, sodium: 450 },
  '土豆(炒)': { kcal: 110, p: 2.0, f: 4.0, c: 18.0, sugar: 1.0, fiber: 2.0, sodium: 200 },
  '土豆烧牛肉': { kcal: 200, p: 14.0, f: 12.0, c: 10.0, sugar: 1.5, fiber: 1.5, sodium: 380 },
  '地三鲜': { kcal: 120, p: 2.0, f: 8.0, c: 11.0, sugar: 2.0, fiber: 2.0, sodium: 320 },
  '奶茶': { kcal: 70, p: 1.0, f: 2.5, c: 11.0, sugar: 10.0, fiber: 0.0, sodium: 30 },
  '宫保鸡丁': { kcal: 190, p: 14.0, f: 11.0, c: 9.0, sugar: 4.0, fiber: 1.0, sodium: 420 },
  '家常豆腐': { kcal: 150, p: 9.0, f: 10.0, c: 7.0, sugar: 1.5, fiber: 1.0, sodium: 400 },
  '寿司': { kcal: 200, p: 6.0, f: 2.5, c: 38.0, sugar: 3.0, fiber: 1.0, sodium: 350 },
  '小笼包': { kcal: 230, p: 11.0, f: 10.0, c: 22.0, sugar: 0.8, fiber: 1.0, sodium: 320 },
  '小米粥': { kcal: 46, p: 1.4, f: 0.7, c: 8.4, sugar: 0.3, fiber: 0.4, sodium: 2 },
  '巧克力': { kcal: 550, p: 7.0, f: 35.0, c: 50.0, sugar: 45.0, fiber: 3.0, sodium: 50 },
  '干煸豆角': { kcal: 140, p: 4.0, f: 10.0, c: 10.0, sugar: 2.0, fiber: 3.0, sodium: 360 },
  '意大利面(熟)': { kcal: 160, p: 6.0, f: 1.0, c: 31.0, sugar: 1.0, fiber: 1.8, sodium: 120 },
  '手撕包菜': { kcal: 80, p: 2.0, f: 5.0, c: 7.0, sugar: 2.0, fiber: 2.5, sodium: 320 },
  '披萨(奶酪)': { kcal: 266, p: 11.0, f: 10.0, c: 33.0, sugar: 4.0, fiber: 2.0, sodium: 600 },
  '排骨汤': { kcal: 60, p: 6.0, f: 3.5, c: 2.0, sugar: 0.0, fiber: 0.0, sodium: 360 },
  '木须肉': { kcal: 150, p: 12.0, f: 9.0, c: 6.0, sugar: 1.5, fiber: 1.0, sodium: 380 },
  '果汁(橙)': { kcal: 45, p: 0.5, f: 0.2, c: 11.0, sugar: 11.0, fiber: 0.2, sodium: 4 },
  '桃子': { kcal: 39, p: 0.9, f: 0.1, c: 10.0, sugar: 8.0, fiber: 1.5, sodium: 1 },
  '梨': { kcal: 44, p: 0.4, f: 0.1, c: 12.0, sugar: 9.0, fiber: 3.1, sodium: 1 },
  '橙子': { kcal: 47, p: 0.8, f: 0.2, c: 12.0, sugar: 9.0, fiber: 2.4, sodium: 1 },
  '橙汁': { kcal: 45, p: 0.5, f: 0.2, c: 11.0, sugar: 11.0, fiber: 0.2, sodium: 4 },
  '毛血旺': { kcal: 150, p: 10.0, f: 11.0, c: 5.0, sugar: 1.5, fiber: 1.0, sodium: 600 },
  '水煮肉片': { kcal: 200, p: 14.0, f: 14.0, c: 6.0, sugar: 1.5, fiber: 1.0, sodium: 520 },
  '汉堡(牛肉)': { kcal: 295, p: 17.0, f: 14.0, c: 25.0, sugar: 5.0, fiber: 1.5, sodium: 550 },
  '河粉(炒)': { kcal: 150, p: 3.0, f: 4.0, c: 26.0, sugar: 0.5, fiber: 0.8, sodium: 280 },
  '油条': { kcal: 380, p: 7.0, f: 18.0, c: 45.0, sugar: 1.0, fiber: 1.5, sodium: 360 },
  '清炒时蔬': { kcal: 60, p: 2.0, f: 4.0, c: 5.0, sugar: 1.5, fiber: 2.0, sodium: 300 },
  '清蒸鱼': { kcal: 120, p: 20.0, f: 4.0, c: 1.0, sugar: 0.0, fiber: 0.0, sodium: 200 },
  '炒青菜': { kcal: 50, p: 2.0, f: 3.5, c: 3.0, sugar: 1.5, fiber: 1.5, sodium: 300 },
  '炒饭': { kcal: 175, p: 6.0, f: 6.0, c: 25.0, sugar: 0.8, fiber: 0.8, sodium: 340 },
  '炸酱面': { kcal: 170, p: 7.0, f: 6.0, c: 23.0, sugar: 1.0, fiber: 1.2, sodium: 400 },
  '炸鸡': { kcal: 300, p: 18.0, f: 20.0, c: 12.0, sugar: 1.0, fiber: 0.5, sodium: 500 },
  '烤鸡': { kcal: 200, p: 25.0, f: 11.0, c: 0.0, sugar: 0.0, fiber: 0.0, sodium: 300 },
  '烤鸭': { kcal: 300, p: 16.0, f: 24.0, c: 3.0, sugar: 0.5, fiber: 0.0, sodium: 400 },
  '烧麦': { kcal: 200, p: 8.0, f: 7.0, c: 26.0, sugar: 1.0, fiber: 1.2, sodium: 310 },
  '煎包': { kcal: 240, p: 10.0, f: 11.0, c: 24.0, sugar: 0.8, fiber: 1.0, sodium: 330 },
  '煎蛋': { kcal: 196, p: 13.0, f: 15.0, c: 1.0, sugar: 0.5, fiber: 0.0, sodium: 150 },
  '煎饼': { kcal: 250, p: 8.0, f: 8.0, c: 36.0, sugar: 1.5, fiber: 1.5, sodium: 300 },
  '煮鸡蛋': { kcal: 144, p: 13.0, f: 9.0, c: 1.0, sugar: 0.5, fiber: 0.0, sodium: 130 },
  '牛奶': { kcal: 54, p: 3.4, f: 3.2, c: 5.0, sugar: 5.0, fiber: 0.0, sodium: 40 },
  '牛肉(瘦,炒)': { kcal: 180, p: 20.0, f: 10.0, c: 2.0, sugar: 0.0, fiber: 0.0, sodium: 60 },
  '牛肉面': { kcal: 130, p: 7.0, f: 3.0, c: 19.0, sugar: 0.5, fiber: 1.0, sodium: 320 },
  '猪肉(瘦,炒)': { kcal: 143, p: 21.0, f: 6.0, c: 1.0, sugar: 0.0, fiber: 0.0, sodium: 55 },
  '番茄炒蛋': { kcal: 90, p: 4.5, f: 6.0, c: 5.0, sugar: 4.0, fiber: 1.0, sodium: 280 },
  '白米饭': { kcal: 116, p: 2.6, f: 0.3, c: 25.9, sugar: 0.1, fiber: 0.3, sodium: 2 },
  '盖浇饭': { kcal: 180, p: 8.0, f: 6.0, c: 26.0, sugar: 0.8, fiber: 1.0, sodium: 400 },
  '米线': { kcal: 110, p: 3.0, f: 1.0, c: 23.0, sugar: 0.3, fiber: 0.8, sodium: 120 },
  '米饭': { kcal: 116, p: 2.6, f: 0.3, c: 25.9, sugar: 0.1, fiber: 0.3, sodium: 2 },
  '粥(白米)': { kcal: 46, p: 1.1, f: 0.3, c: 10.0, sugar: 0.5, fiber: 0.2, sodium: 2 },
  '糖醋排骨': { kcal: 350, p: 15.0, f: 25.0, c: 12.0, sugar: 10.0, fiber: 0.0, sodium: 420 },
  '糖醋里脊': { kcal: 280, p: 14.0, f: 14.0, c: 22.0, sugar: 14.0, fiber: 0.5, sodium: 400 },
  '糖醋鱼': { kcal: 200, p: 16.0, f: 10.0, c: 12.0, sugar: 8.0, fiber: 0.3, sodium: 380 },
  '紫菜蛋花汤': { kcal: 30, p: 2.0, f: 1.5, c: 2.0, sugar: 0.5, fiber: 0.4, sodium: 340 },
  '红烧排骨': { kcal: 350, p: 15.0, f: 28.0, c: 6.0, sugar: 4.0, fiber: 0.0, sodium: 420 },
  '红烧肉': { kcal: 480, p: 8.0, f: 45.0, c: 5.0, sugar: 3.0, fiber: 0.0, sodium: 400 },
  '红烧茄子': { kcal: 130, p: 2.0, f: 9.0, c: 11.0, sugar: 3.0, fiber: 1.5, sodium: 350 },
  '红烧鱼': { kcal: 180, p: 18.0, f: 10.0, c: 4.0, sugar: 1.5, fiber: 0.3, sodium: 380 },
  '羊肉串': { kcal: 250, p: 18.0, f: 18.0, c: 2.0, sugar: 0.5, fiber: 0.0, sodium: 420 },
  '肉夹馍': { kcal: 230, p: 12.0, f: 9.0, c: 26.0, sugar: 1.0, fiber: 1.5, sodium: 400 },
  '花卷': { kcal: 214, p: 6.4, f: 1.0, c: 43.0, sugar: 1.0, fiber: 1.3, sodium: 160 },
  '苹果': { kcal: 52, p: 0.3, f: 0.2, c: 14.0, sugar: 10.0, fiber: 2.4, sodium: 1 },
  '草莓': { kcal: 32, p: 0.7, f: 0.2, c: 7.0, sugar: 5.0, fiber: 2.0, sodium: 1 },
  '葡萄': { kcal: 43, p: 0.5, f: 0.2, c: 10.0, sugar: 9.0, fiber: 0.9, sodium: 2 },
  '葱爆羊肉': { kcal: 220, p: 16.0, f: 15.0, c: 4.0, sugar: 1.0, fiber: 0.6, sodium: 420 },
  '蒸蛋': { kcal: 90, p: 7.0, f: 6.0, c: 2.0, sugar: 0.5, fiber: 0.0, sodium: 180 },
  '薯条': { kcal: 310, p: 4.0, f: 15.0, c: 40.0, sugar: 0.3, fiber: 3.0, sodium: 250 },
  '蛋炒饭': { kcal: 180, p: 6.0, f: 7.0, c: 24.0, sugar: 0.8, fiber: 0.8, sodium: 350 },
  '蛋糕': { kcal: 350, p: 5.0, f: 15.0, c: 50.0, sugar: 35.0, fiber: 1.0, sodium: 200 },
  '螺蛳粉': { kcal: 130, p: 3.0, f: 3.0, c: 22.0, sugar: 0.5, fiber: 1.5, sodium: 600 },
  '西瓜': { kcal: 30, p: 0.6, f: 0.1, c: 7.0, sugar: 6.0, fiber: 0.4, sodium: 1 },
  '西红柿鸡蛋汤': { kcal: 35, p: 2.0, f: 2.0, c: 3.0, sugar: 1.5, fiber: 0.5, sodium: 320 },
  '豆浆': { kcal: 31, p: 3.0, f: 1.6, c: 1.2, sugar: 0.6, fiber: 0.3, sodium: 3 },
  '豆腐': { kcal: 76, p: 8.0, f: 4.8, c: 1.9, sugar: 0.3, fiber: 0.4, sodium: 7 },
  '辣子鸡': { kcal: 280, p: 18.0, f: 20.0, c: 8.0, sugar: 1.0, fiber: 1.0, sodium: 450 },
  '酸奶': { kcal: 72, p: 2.5, f: 2.7, c: 9.0, sugar: 9.0, fiber: 0.0, sodium: 40 },
  '酸辣土豆丝': { kcal: 110, p: 2.0, f: 6.0, c: 13.0, sugar: 1.0, fiber: 2.0, sodium: 300 },
  '酸辣汤': { kcal: 40, p: 3.0, f: 2.0, c: 4.0, sugar: 1.0, fiber: 0.6, sodium: 480 },
  '锅包肉': { kcal: 300, p: 14.0, f: 16.0, c: 24.0, sugar: 12.0, fiber: 0.5, sodium: 400 },
  '雪碧': { kcal: 41, p: 0.0, f: 0.0, c: 10.0, sugar: 10.0, fiber: 0.0, sodium: 10 },
  '青椒肉丝': { kcal: 160, p: 12.0, f: 10.0, c: 6.0, sugar: 2.0, fiber: 1.5, sodium: 350 },
  '青菜(炒)': { kcal: 50, p: 2.0, f: 3.5, c: 3.0, sugar: 1.5, fiber: 1.5, sodium: 300 },
  '面包(白)': { kcal: 265, p: 9.0, f: 3.2, c: 50.0, sugar: 6.0, fiber: 2.5, sodium: 360 },
  '面条(煮)': { kcal: 110, p: 4.5, f: 0.6, c: 22.0, sugar: 0.5, fiber: 1.2, sodium: 5 },
  '饺子(猪肉白菜)': { kcal: 200, p: 9.0, f: 8.0, c: 24.0, sugar: 0.6, fiber: 1.0, sodium: 320 },
  '饺子(韭菜鸡蛋)': { kcal: 185, p: 8.0, f: 6.5, c: 25.0, sugar: 0.6, fiber: 1.2, sodium: 300 },
  '饼干': { kcal: 450, p: 7.0, f: 18.0, c: 65.0, sugar: 25.0, fiber: 2.0, sodium: 400 },
  '馄饨': { kcal: 160, p: 8.0, f: 5.0, c: 20.0, sugar: 0.5, fiber: 0.8, sodium: 340 },
  '馒头': { kcal: 223, p: 7.0, f: 1.1, c: 47.0, sugar: 1.0, fiber: 1.3, sodium: 165 },
  '香蕉': { kcal: 89, p: 1.1, f: 0.3, c: 23.0, sugar: 12.0, fiber: 2.6, sodium: 1 },
  '鱼香肉丝': { kcal: 150, p: 10.0, f: 8.0, c: 9.0, sugar: 5.0, fiber: 1.5, sodium: 400 },
  '鱼香茄子': { kcal: 130, p: 2.0, f: 9.0, c: 11.0, sugar: 4.0, fiber: 1.5, sodium: 380 },
  '鸡汤': { kcal: 45, p: 5.0, f: 2.5, c: 1.0, sugar: 0.0, fiber: 0.0, sodium: 300 },
  '鸡胸肉(煮)': { kcal: 133, p: 24.0, f: 5.0, c: 0.0, sugar: 0.0, fiber: 0.0, sodium: 40 },
  '鸡蛋羹': { kcal: 90, p: 7.0, f: 6.0, c: 2.0, sugar: 0.5, fiber: 0.0, sodium: 180 },
  '麻婆豆腐': { kcal: 130, p: 9.0, f: 9.0, c: 6.0, sugar: 1.5, fiber: 1.0, sodium: 520 },
  '麻辣烫': { kcal: 90, p: 5.0, f: 4.0, c: 9.0, sugar: 1.5, fiber: 1.5, sodium: 600 },
  '麻辣香锅': { kcal: 160, p: 10.0, f: 12.0, c: 6.0, sugar: 1.5, fiber: 1.5, sodium: 700 },
  '麻酱拌面': { kcal: 200, p: 7.0, f: 9.0, c: 24.0, sugar: 1.0, fiber: 1.2, sodium: 380 },
  '黄焖鸡米饭': { kcal: 180, p: 14.0, f: 8.0, c: 16.0, sugar: 0.8, fiber: 1.0, sodium: 480 }
};

// USDA FoodData Central 映射层：Foundation Foods 全量包（2026-04-30，CC0 公有领域，可商用免署名）
// 取值直接来自包的能量/蛋白/脂肪/碳水/膳食纤维/钠原字段；USDA 未收录「糖」的条目一律记 0。
// 中英映射既可能是「同一食材的美式做法」，也可能与《中国食物成分表》数值有差异，属预期，用户可通过纠错通道覆盖。
var USDA = {
  '白吐司面包': { kcal: 270, p: 9.4, f: 3.6, c: 49.2, sugar: 0, fiber: 0, sodium: 477 },
  '大米粉': { kcal: 359, p: 6.9, f: 1.3, c: 79.8, sugar: 0, fiber: 0, sodium: 5 },
  '蛋黄粉': { kcal: 654, p: 34.2, f: 55.5, c: 1.1, sugar: 0, fiber: 0, sodium: 149 },
  '蛋清粉': { kcal: 376, p: 79.9, f: 0.7, c: 6, sugar: 0, fiber: 0, sodium: 1250 },
  '低筋糕点粉': { kcal: 358, p: 8.8, f: 1.6, c: 77.2, sugar: 0, fiber: 0, sodium: 1 },
  '低脂白干酪': { kcal: 84, p: 11, f: 2.3, c: 4.3, sugar: 0, fiber: 0, sodium: 321 },
  '法兰克福香肠': { kcal: 314, p: 11.7, f: 28, c: 2.9, sugar: 0, fiber: 0, sodium: 872 },
  '高筋面包粉': { kcal: 363, p: 14.3, f: 1.7, c: 72.8, sugar: 0, fiber: 0, sodium: 3 },
  '黑线鳕鱼': { kcal: 74, p: 16.3, f: 0.5, c: 0, sugar: 0, fiber: 0, sodium: 213 },
  '鸡腿肉（炖熟去皮）': { kcal: 156, p: 23.9, f: 6, c: 0, sugar: 0, fiber: 0, sodium: 117 },
  '鸡胸肉（炖熟去皮去骨）': { kcal: 166, p: 32.1, f: 3.2, c: 0, sugar: 0, fiber: 0, sodium: 47 },
  '里科塔奶酪': { kcal: 157, p: 7.8, f: 11, c: 6.9, sugar: 0, fiber: 0, sodium: 105 },
  '绿青鳕鱼': { kcal: 56, p: 12.3, f: 0.4, c: 0, sugar: 0, fiber: 0, sodium: 333 },
  '马苏里拉奶酪': { kcal: 298, p: 23.7, f: 20.4, c: 4.4, sugar: 0, fiber: 0, sodium: 699 },
  '美式奶酪片': { kcal: 375, p: 17.5, f: 31.1, c: 6.4, sugar: 0, fiber: 0, sodium: 1600 },
  '猕猴桃': { kcal: 65, p: 1, f: 0.6, c: 13.8, sugar: 0, fiber: 0, sodium: 2 },
  '牛里脊（烤）': { kcal: 176, p: 27.7, f: 6.4, c: 0, sugar: 0, fiber: 0, sodium: 54 },
  '糯米粉': { kcal: 358, p: 6.7, f: 1.2, c: 80.1, sugar: 0, fiber: 0, sodium: 6 },
  '帕玛森干酪': { kcal: 421, p: 29.6, f: 28, c: 12.4, sugar: 0, fiber: 0, sodium: 1750 },
  '切达奶酪': { kcal: 408, p: 23.3, f: 34, c: 2.4, sugar: 0, fiber: 0, sodium: 654 },
  '全麦面粉': { kcal: 370, p: 15.1, f: 2.7, c: 71.2, sugar: 0, fiber: 0, sodium: 3 },
  '全麦吐司面包': { kcal: 254, p: 12.3, f: 3.6, c: 43.1, sugar: 0, fiber: 0, sodium: 450 },
  '全脂大豆粉': { kcal: 452, p: 38.6, f: 20.7, c: 27.9, sugar: 0, fiber: 0, sodium: 2 },
  '瑞士奶酪': { kcal: 393, p: 27, f: 31, c: 1.4, sugar: 0, fiber: 0, sodium: 185 },
  '莎莎酱': { kcal: 29, p: 1.4, f: 0.2, c: 6.7, sugar: 0, fiber: 0, sodium: 656 },
  '熟羽衣甘蓝': { kcal: 36, p: 2.9, f: 1.2, c: 5.3, sugar: 0, fiber: 0, sodium: 16 },
  '水浸金枪鱼罐头': { kcal: 90, p: 19, f: 0.9, c: 0.1, sugar: 0, fiber: 0, sodium: 219 },
  '脱脂大豆粉': { kcal: 366, p: 51.1, f: 3.3, c: 32.9, sugar: 0, fiber: 24.3, sodium: 2 },
  '无花果干': { kcal: 249, p: 3.3, f: 0.9, c: 63.9, sugar: 0, fiber: 0, sodium: 10 },
  '无糖西柚汁': { kcal: 37, p: 0.6, f: 0.7, c: 7.6, sugar: 0, fiber: 0, sodium: 1 },
  '西班牙辣香肠（煎熟）': { kcal: 346, p: 19.3, f: 28.1, c: 2.6, sugar: 0, fiber: 0, sodium: 983 },
  '希腊酸奶（脱脂草莓）': { kcal: 83, p: 8.1, f: 0.2, c: 12.2, sugar: 0, fiber: 0, sodium: 32 },
  '希腊酸奶（脱脂原味）': { kcal: 61, p: 10.3, f: 0.4, c: 3.6, sugar: 0, fiber: 0, sodium: 36 },
  '燕麦葡萄干软饼干': { kcal: 430, p: 5.8, f: 14.3, c: 69.6, sugar: 0, fiber: 0, sodium: 314 },
  '椰油': { kcal: 833, p: 0, f: 99.1, c: 0.8, sugar: 0, fiber: 0, sodium: 0 },
  '意式番茄面酱': { kcal: 45, p: 1.4, f: 1.5, c: 8.1, sugar: 0, fiber: 0, sodium: 419 },
  '意式香肠（煎熟）': { kcal: 322, p: 18.2, f: 26.2, c: 2.2, sugar: 0, fiber: 0, sodium: 766 },
  '鹰嘴豆（干）': { kcal: 383, p: 21.3, f: 6.3, c: 60.4, sugar: 0, fiber: 0, sodium: 9 },
  '油浸橄榄': { kcal: 130, p: 1.2, f: 12.9, c: 5, sugar: 0, fiber: 0, sodium: 1620 },
  '羽衣甘蓝（生）': { kcal: 35, p: 2.9, f: 1.5, c: 4.4, sugar: 0, fiber: 0, sodium: 53 },
  '玉米细粉': { kcal: 364, p: 6.2, f: 1.7, c: 80.8, sugar: 0, fiber: 0, sodium: 0 },
  '早餐牛肉香肠': { kcal: 328, p: 13.3, f: 28.7, c: 3.4, sugar: 0, fiber: 0, sodium: 866 },
  '芝麻酱（美式柔滑）': { kcal: 697, p: 19.7, f: 62.4, c: 14.2, sugar: 0, fiber: 0, sodium: 64 },
  '中筋面粉': { kcal: 362, p: 12, f: 1.7, c: 74.6, sugar: 0, fiber: 0, sodium: 2 },
  '中式蛋炒饭（无肉）': { kcal: 174, p: 3.8, f: 3.2, c: 32.5, sugar: 0, fiber: 0, sodium: 361 },
  '中式糖醋里脊': { kcal: 260, p: 8.9, f: 13.6, c: 25.5, sugar: 0, fiber: 0, sodium: 304 },
  'T骨牛排（烤）': { kcal: 219, p: 27.3, f: 11.4, c: 0, sugar: 0, fiber: 0, sodium: 67 },
};

var NUTRITION = Object.assign({}, CURATED, USDA);

function round(n) {
  return Math.round(n);
}

// 单品换算：命中营养库返回整数营养；未命中且模型未给估算则返回 null
function calcNutrition(name, weightG) {
  var base = NUTRITION[name];
  if (!base) return null;
  var factor = (weightG || 0) / 100;
  return {
    name: name,
    weightG: weightG || 0,
    kcal: round(base.kcal * factor),
    proteinG: round(base.p * factor),
    fatG: round(base.f * factor),
    carbG: round(base.c * factor),
    sugarG: round(base.sugar * factor),
    fiberG: round(base.fiber * factor),
    sodiumMg: round(base.sodium * factor)
  };
}

// 检索营养库：把全角括号、空格统一后再匹配，供手动搜索使用。
// 排序：完全同名 > 前缀命中 > 中间包含；同档位里名字更短（更接近通用菜名）的在前。
function normalizeText(value) {
  return String(value == null ? '' : value)
    .replace(/[（［【]/g, '(')
    .replace(/[）］】]/g, ')')
    .replace(/[，,、]/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function searchFoods(keyword, limit) {
  var key = normalizeText(keyword);
  if (!key) return [];
  var max = limit > 0 ? limit : 20;
  var matched = [];
  Object.keys(NUTRITION).forEach(function (name) {
    var text = normalizeText(name);
    var index = text.indexOf(key);
    if (index < 0) return;
    var base = NUTRITION[name];
    var tier = index === 0 ? (text.length === key.length ? 0 : 1) : 2;
    matched.push({ name: name, kcal: base.kcal, proteinG: base.p, fatG: base.f, carbG: base.c, score: tier * 100000 + index * 100 + text.length });
  });
  matched.sort(function (a, b) { return a.score - b.score || a.name.localeCompare(b.name); });
  return matched.slice(0, max).map(function (item) {
    return { name: item.name, kcal: item.kcal, proteinG: item.proteinG, fatG: item.fatG, carbG: item.carbG };
  });
}

module.exports = {
  CURATED: CURATED,
  NUTRITION: NUTRITION,
  calcNutrition: calcNutrition,
  searchFoods: searchFoods
};
