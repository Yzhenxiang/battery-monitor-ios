import { test } from "node:test";
import assert from "node:assert/strict";
import { batteryAlerts, chargeOutcome, integrateAh, learnRange, outputWatts, parkingOutcome, regenerationEnergy, rideSummary, sampleFor, TARGET, watts } from "../src/battery.ts";

test("电流积分只累计有效连续样本，并区分充电与放电", () => {
  // 测试方法：电流积分
  // 测试场景：两个放电片段，中间断采，随后发生充电
  // 断言条件：跳过断采，分别累计正向和负向电流
  const samples = [{ at: 0, amps: -36 }, { at: 10000, amps: -36 }, { at: 80000, amps: -36 }, { at: 90000, amps: -36 }, { at: 100000, amps: 36 }, { at: 110000, amps: 36 }];
  assert.equal(integrateAh(samples, "discharge").toFixed(3), "0.225");
  assert.equal(integrateAh(samples, "charge").toFixed(3), "0.125");
});

test("充电回放达到三分钟才确认，并从候选起点累计", () => {
  // 测试方法：充电识别
  // 测试场景：刹车回流、短时充电和持续充电
  // 断言条件：刹车和短时结束不记账，持续充电从开始时积分
  assert.equal(chargeOutcome(12, true, true).phase, "ignored");
  assert.equal(chargeOutcome(179, false, false).phase, "pending");
  assert.equal(chargeOutcome(179, false, true).phase, "ignored");
  assert.equal(chargeOutcome(180, false, false).phase, "confirmed");
  const record = chargeOutcome(240, false, true);
  assert.equal(record.phase, "saved");
  assert.equal(record.ah.toFixed(2), "0.80");
});

test("续航学习不会使用缺耗电或缺里程的记录", () => {
  // 测试方法：骑行结算与续航学习
  // 测试场景：缺定位、单条有效记录、再增加有效记录
  // 断言条件：缺定位没有轨迹；两条有效记录后按总量计算续航
  const missing = rideSummary(TARGET, 0, 240, false, false);
  assert.equal(missing.distance, null);
  assert.equal(missing.route, false);
  const first = rideSummary(TARGET, 0, 240, true, true);
  const second = rideSummary(TARGET, 1000000, 360, true, false);
  assert.equal(learnRange([first, missing], 20), null);
  const learned = learnRange([first, second, missing], 20);
  assert.equal(learned.km, 20 * (first.distance + second.distance) / (first.ah + second.ah));
});

test("告警引擎只接受有效读数并独立控制七个类别", () => {
  // 测试方法：告警计算
  // 测试场景：演示样本触发七类、关闭低电量、收到过期或空数据
  // 断言条件：仅报告启用的类别，过期与无数据均不生成事件
  const sample = {...sampleFor(TARGET), soc: 9, amps: -64, cellMin: 2.6, cellMax: 3.9, tempMin: -13, tempMax: 61};
  const keys = batteryAlerts(sample, {}, true);
  assert.equal(new Set(keys).size, 7);
  assert.ok(!batteryAlerts(sample, {lowSoc:false}, true).includes("lowSoc"));
  assert.deepEqual(batteryAlerts(sample, {}, false), []);
  assert.deepEqual(batteryAlerts(null, {}, true), []);
});

test("停车结算尊重功率阈值，充电分支必须有静止定位", () => {
  // 测试方法：停车自动结算
  // 测试场景：低功率未达时长、稳定充电但位置未知、稳定充电且位置静止
  // 断言条件：各分支满足自己的条件后才允许自动结束
  assert.equal(parkingOutcome({ watts: 0.8, limit: 1.4, seconds: 9, required: 10, charging: false, stationary: null }), false);
  assert.equal(parkingOutcome({ watts: 0.8, limit: 0.5, seconds: 10, required: 10, charging: false, stationary: true }), false);
  assert.equal(parkingOutcome({ watts: 0.8, limit: 1.4, seconds: 10, required: 10, charging: false, stationary: null }), true);
  assert.equal(parkingOutcome({ watts: 300, limit: 1.4, seconds: 10, required: 10, charging: true, stationary: null }), false);
  assert.equal(parkingOutcome({ watts: 300, limit: 1.4, seconds: 10, required: 10, charging: true, stationary: true }), true);
});

test("实时功率保留方向，输出功率只统计放电", () => {
  // 测试方法：电池输出功率
  // 测试场景：电池在 80 V 时分别放电、充电和静置
  // 断言条件：实时功率区分方向，充电不算对外输出
  const s = sampleFor(TARGET, undefined, { volts: 80 });
  assert.equal(watts({ ...s, amps: -4 }), -320);
  assert.equal(outputWatts({ ...s, amps: -4 }), 320);
  assert.equal(watts({ ...s, amps: 4 }), 320);
  assert.equal(outputWatts({ ...s, amps: 4 }), 0);
  assert.equal(outputWatts({ ...s, amps: 0 }), 0);
});

test("动能回收同时累计 Ah 与 Wh，并排除插电和断采", () => {
  // 测试方法：动能回收积分
  // 测试场景：刹车回收后出现采样中断、插电和放电
  // 断言条件：只累计明确属于刹车回收且连续的正向样本
  const samples = [
    { at: 0, amps: 18, volts: 80, regeneration: true },
    { at: 6000, amps: 18, volts: 80, regeneration: true },
    { at: 12000, amps: 18, volts: 80, regeneration: true },
    { at: 80000, amps: 18, volts: 80, regeneration: true },
    { at: 90000, amps: 18, volts: 80 },
    { at: 100000, amps: 18, volts: 80 },
    { at: 110000, amps: -18, volts: 80, regeneration: true },
    { at: 120000, amps: -18, volts: 80, regeneration: true },
  ];
  const result = regenerationEnergy(samples);
  assert.equal(result.ah.toFixed(3), "0.060");
  assert.equal(result.wh.toFixed(2), "4.80");
});
