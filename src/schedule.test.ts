import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeSchedule,scheduleDue} from './schedule.ts';

const schedule=normalizeSchedule({enabled:true,intervalDays:3,time:'21:00'});
const digest={date:'2026-12-06',status:'recommended'};
test('three-day schedule waits until the due Shanghai evening and catches up after a missed day',()=>{
  assert.equal(scheduleDue(schedule,digest,new Date('2026-12-07T13:00:00Z')),false);
  assert.equal(scheduleDue(schedule,digest,new Date('2026-12-08T13:00:00Z')),false);
  assert.equal(scheduleDue(schedule,digest,new Date('2026-12-09T12:59:59Z')),false);
  assert.equal(scheduleDue(schedule,digest,new Date('2026-12-09T13:00:00Z')),true);
  assert.equal(scheduleDue(schedule,digest,new Date('2026-12-10T01:00:00Z')),false);
  assert.equal(scheduleDue(schedule,digest,new Date('2026-12-10T13:00:00Z')),true);
  assert.equal(scheduleDue(schedule,{date:'2026-12-09',status:'recommended'},new Date('2026-12-09T14:00:00Z')),false);
});
test('schedule pause, empty history, failed generation and calendar boundaries remain predictable',()=>{
  assert.equal(scheduleDue({...schedule,enabled:false},null,new Date('2026-12-09T13:00:00Z')),false);
  assert.equal(scheduleDue(schedule,null,new Date('2026-12-09T12:00:00Z')),false);
  assert.equal(scheduleDue(schedule,null,new Date('2026-12-09T13:00:00Z')),true);
  assert.equal(scheduleDue(schedule,{date:'2026-12-09',status:'validation_failure'},new Date('2026-12-09T14:00:00Z')),true);
  assert.equal(scheduleDue(schedule,{date:'2026-12-30',status:'recommended'},new Date('2027-01-02T13:00:00Z')),true);
  assert.equal(scheduleDue(schedule,{date:'2026-12-30',status:'recommended'},new Date('2027-01-01T13:00:00Z')),false);
});
test('toggling the schedule preserves interval and time, with safe defaults for older settings',()=>{
  assert.deepEqual(normalizeSchedule({...schedule,enabled:false}),{...schedule,enabled:false});
  assert.equal(normalizeSchedule({enabled:true,time:'21:00'}).intervalDays,3);
  assert.equal(normalizeSchedule({intervalDays:0,time:'29:99'}).time,'21:00');
  assert.equal(normalizeSchedule({intervalDays:0}).intervalDays,3);
});
