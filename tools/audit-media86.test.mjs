import test from 'node:test';
import assert from 'node:assert/strict';
import {feedImages} from '../.runtime-ts/src/v5/qzone-content.js';
import {classifyWakeVision} from '../.runtime-ts/src/async-vision-backfill.js';
test('qzone UI assets are not feed images',()=>{
 const pic='https://qpic.cn/shared/photo.jpg';
 assert.deepEqual(feedImages({pics:['https://qzonestyle.gtimg.cn/qzone_v6/img/placeholder.png',pic]}).imageUrls,[pic]);
});
test('explicit image questions need an image',()=>{
 for(const text of ['你看得见吗','识别一下','这张图']){
 const check=hasMedia=>classifyWakeVision({isGroup:true,wakeReason:'atMention',unreadMessages:[{text,hasMedia}]}).explicit;
 assert.equal(check(true),true); assert.equal(check(false),false);
 }
});
