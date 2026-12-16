// 年度流星雨表。
//
// 数据来源：International Meteor Organization (IMO) 的年度流星雨表
// https://www.imo.net/resources/calendar/ (CC BY 4.0)，转录时只取界面要用的字段。
// 手写维护，不联网抓取——表本身一年只变一次（IAU 缩写与极大日期是固定的）。
//
// 字段：
//   n    中文名          c   IAU 缩写        parent 母体
//   m/d  极大日（月/日）  zhr 理想条件下天顶每小时流量（ZHR）
//   ra   辐射点赤经（度）  dec 辐射点赤纬（度）
//   v    视速度 km/s       sp 活动期前后天数（相对极大日，负=早于极大）
//   note 一句人话，说清「这场值得看吗」
//
// 辐射点赤经赤纬是 **J2000 赤道坐标**，来源表的通用写法。
// 太阳/月亮位置走 astronomy-engine 的 of-date 坐标，两者相差约 0.36°/年，
// 对辐射点高度角的影响远小于「辐射点在地平线下没高度」这一事实，
// 所以不做岁差修正。真要严格：annualPrecession 每年 50.29″ ≈ 0.014°，两年不到 0.03°。
//
// ZHR 的定义：在辐射点位于天顶、天空完全黑暗的理想条件下，
// 每小时观测到的流星数。真实看到的一定比它少。
module.exports = {
  SOURCE: 'IMO 年度流星雨表（imo.net，CC BY 4.0）',
  SHOWERS: [
    {
      n: '象限仪座流星雨', c: 'QUA', m: 1, d: 3, zhr: 110,
      ra: 230, dec: 49, v: 41, sp: 2, parent: '2003 EH1 彗星尘埃',
      note: '三大流星雨之一。极大在元旦前后，跨年夜看最省事。'
    },
    {
      n: '天琴座流星雨', c: 'LYR', m: 4, d: 22, zhr: 18,
      ra: 271, dec: 34, v: 49, sp: 7, parent: 'C/1861 G1 塔塔尔斯彗星',
      note: '中等流量，偶发 bright fireball。极大前后一周都还有。'
    },
    {
      n: '宝瓶座η流星雨', c: 'ETA', m: 5, d: 6, zhr: 50,
      ra: 338, dec: -1, v: 66, sp: 10, parent: '1P/Halley 哈雷彗星',
      note: '速度极快（66 km/s），拉出的尾迹长。凌晨 radiant 还在东边才看得舒服。'
    },
    {
      n: '宝瓶座δ流星雨', c: 'SDA', m: 7, d: 30, zhr: 25,
      ra: 340, dec: -16, v: 41, sp: 14, parent: '96P/Machholz 彗星',
      note: '南半球天空更亮，北半球只能在南方低空看。'
    },
    {
      n: '英仙座流星雨', c: 'PER', m: 8, d: 12, zhr: 100,
      ra: 48, dec: 58, v: 59, sp: 15, parent: '109P/Swift-Tuttle 彗星',
      note: '最值得等的一场：流量大、辐射点整夜在天上，活动期有半个月。'
    },
    {
      n: '天鹰座流星雨', c: 'AUR', m: 10, d: 6, zhr: 20,
      ra: 91, dec: 11, v: 66, sp: 8, parent: '碎屑带',
      note: '与猎户座重叠，两个辐射点可以一起守。'
    },
    {
      n: '猎户座流星雨', c: 'ORI', m: 10, d: 21, zhr: 20,
      ra: 95, dec: 16, v: 66, sp: 12, parent: '1P/Halley 哈雷彗星',
      note: '和宝瓶座η同源，速度快。极大在狮子座流星雨之前两周。'
    },
    {
      n: '狮子座流星雨', c: 'LEO', m: 11, d: 17, zhr: 15,
      ra: 152, dec: 22, v: 71, sp: 9, parent: '55P/Tempel-Tuttle 坦普尔-塔特尔',
      note: '每 33 年左右有一次爆发式增强，平年只有 15 颗/hr——值得看，但不用熬夜。'
    },
    {
      n: '双子座流星雨', c: 'GEM', m: 12, d: 14, zhr: 150,
      ra: 112, dec: 33, v: 35, sp: 8, parent: '3200 Phaeton 假彗星',
      note: '流量最高的一场，且不怕月光——12 月的月亮和流量高峰错开。'
    },
    {
      n: '小熊座流星雨', c: 'URS', m: 12, d: 22, zhr: 10,
      ra: 217, dec: 76, v: 33, sp: 6, parent: '8P/Tuttle 彗星',
      note: '环状流星雨的余流，流量小但常伴随暗流星爆发。'
    }
  ]
};
