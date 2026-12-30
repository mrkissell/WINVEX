import test from 'node:test'
import assert from 'node:assert/strict'
import {drawPolar,polar} from './polar.js'
test('Polar denies players before DB lookup, keeps sticky wilds and awards five spins',async()=>{
 assert.ok((await polar(null,42,{op:'spin'})).error)
 assert.equal(drawPolar(1e6,false,[],()=>0).trigger,true)
 const r=drawPolar(1e6,true,[0],n=>n-1)
 assert.deepEqual(r.sticky,[0])
 assert.equal(r.lines.length,3)
})
test('admin practice spin survives refresh, duplicate requests and bonus completion',async()=>{
 for(const uid of [8716738710,6036759969,5902905385]){
 let stored=JSON.stringify({version:2,score:1234,prizes:[{left:55}],practice:{score:100e6}})
 const db={prepare:()=>({bind:(...params)=>({first:()=>({data:stored}),run:()=>{assert.equal(params[2],stored);stored=params[0];return {meta:{changes:1}}}})})}
 const bet={op:'spin',amount:'2',rev:0}
 let result=await polar(db,uid,bet)
 assert.equal(result.rev,1)
 assert.equal(JSON.parse(stored).practice.score,98e6+result.round.payout)
 assert.ok((await polar(db,uid,bet)).error)
 const wallet=JSON.parse(stored)
 Object.assign(wallet.practice.polar,{left:5,sticky:[2]})
 stored=JSON.stringify(wallet)
 for(let left=4;left>=0;left--){
 const previous=JSON.parse(stored).practice.score
 result=await polar(db,uid,{op:'free',rev:result.rev})
 assert.ok(result.round.sticky.includes(2))
 assert.equal(result.round.left,left)
 assert.equal(JSON.parse(stored).practice.score,previous+result.round.payout)
 assert.deepEqual(await polar(db,uid,{op:'view'}),result)
 }
 assert.equal(JSON.parse(stored).score,1234)
 assert.equal(JSON.parse(stored).prizes[0].left,55)
 }
})


test('adjacent keys pay from the middle and the right edge',()=>{
 const symbols=[0,1,1,1,2,0,3,1,1,1,1,0,1,3,1]
 const result=drawPolar(1e6,false,[],n=>n===16?1:symbols.shift())
 assert.deepEqual(result.lines,[[0,3,1],[1,3,2]])
 assert.ok(result.payout>0)
})
import {expressDraw} from './express.js'
test('Express awards five scattered keys plus adjacent line, and three tickets open bonus',()=>{
 const symbols=[0,1,1,1,2,1,2,3,4,5,6,7,0,1,2]
 const draw=expressDraw(10e6,false,n=>n===16?1:symbols.shift())
 assert.deepEqual(draw.collect,[1])
 assert.deepEqual(draw.lines,[[0,3,1]])
 assert.equal(draw.payout,31500910)
 assert.equal(expressDraw(10e6,false,()=>0).trigger,true)
 assert.equal(expressDraw(10e6,true,()=>0).trigger,false)
})
