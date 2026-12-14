const test=require('node:test');
const assert=require('node:assert/strict');
const {hierarchy,ordered,match,sources}=require('../notebooks');

test('notebook paths exclude system records and terminate even with stale parents',()=>{
  const {names}=hierarchy([
    {id:'a',title:'Sensing'},{id:'b',title:'Vision',parentId:'a'},
    {id:'c',title:'Archived',deletedAt:'yesterday'},{id:'d',title:'Transfer',parentId:'c'},
    {id:'loop',title:'Review',parentId:'loop'},
    {id:'research',system:true,title:'Research'},{id:'p',name:'People',title:'People'}
  ]);
  assert.deepEqual([...names.values()],['Sensing','Sensing / Vision','Transfer','Review']);
});

test('ordered notebook pages preserve children, orphans, code and tag search',()=>{
  const child={id:'child',parentPageId:'parent',content:'```\ntransform_policy()\n```',tags:['Robot']};
  const orphan={id:'lost',parentPageId:'old'};
  const pages=[child,orphan,{id:'parent'},{id:'other'}];
  assert.deepEqual(ordered(pages).map(p=>p.id),['parent','child','other','lost']);
  assert.ok(match(child,'#robot'));
  assert.ok(match(child,'transform_policy'));
  assert.equal(match(child,'#other'),false);
});

test('notebook source links resolve the current paper, Lab and Reading titles without copying or restoring records',()=>{
  const db={
    notes:[{id:'a',title:'Source',type:'page',tags:['paper'],notebookId:'outside'},
      {id:'doc',attachments:[{type:'application/pdf'}]},
      {id:'b',title:'Ordinary note'},{id:'own',notebookId:'book',type:'page',doi:'123'},
      {id:'deleted',deletedAt:'yesterday'}],
    links:[{id:'a',title:'Fallback',metadata:{title:'Web title'}},{id:'removed',deletedAt:'yesterday'}],
    researchLab:[{id:'a',title:'Trial 5'},{id:'gone',deletedAt:'yesterday'}]
  };
  const index=sources(db,'book');
  assert.deepEqual([...index.keys()],['notes:a','notes:doc','notes:b','links:a','lab:a']);
  assert.equal(index.get('notes:doc').type,'Paper');
  assert.equal(index.get('links:a').title,'Web title');
  db.researchLab[0].title='Trial 6';
  assert.equal(sources(db,'book').get('lab:a').title,'Trial 6');
});
