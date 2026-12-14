// Shared between the browser editor and the server's record validator.
const LabSchema=(()=>{
  const kinds={
    paper:{label:'Literature',noun:'paper',stages:['To review','Extracted','Verified'],fields:{
      citation:'Authors, year and DOI',method:'Method',dataset:'Data and sample',metrics:'Metrics and baselines',
      findings:'Findings',limits:'Limitations',evidence:'Evidence and page references',next:'Next reading step'}},
    gap:{label:'Gaps',noun:'gap',stages:['Candidate','Investigating','Supported','Ruled out'],fields:{
      rationale:'What is missing or inconsistent?',evidence:'Evidence for and against',next:'Search or validation step'}},
    question:{label:'Questions',noun:'question',stages:['Open','Testing','Answered','Parked'],fields:{
      rationale:'Why this matters',hypothesis:'Testable hypothesis',prediction:'Predicted outcome',falsifier:'What would refute it?',
      evidence:'Evidence and answer',next:'Next step'}},
    experiment:{label:'Experiments',noun:'experiment',stages:['Planned','Running','Analyzing','Complete','Inconclusive'],fields:{
      hypothesis:'Hypothesis',protocol:'Protocol and controls',dataset:'Data and split',environment:'Code version, environment and seed',
      metrics:'Metric and success threshold',results:'Results, errors and artifacts',decision:'Interpretation and decision',next:'Next step'}},
    publication:{label:'Publications',noun:'publication',stages:['Idea','Drafting','Review','Submitted','Revision','Accepted','Published','Declined'],fields:{
      contribution:'Main contribution',venue:'Target venue',authors:'Authors and roles',outline:'Outline and claims',
      checklist:'Submission checklist',reviews:'Submission ID, decisions and reviewer feedback',url:'Manuscript link or DOI',next:'Next milestone'}},
    review:{label:'Coach',noun:'review',stages:['Active','Reviewed'],fields:{
      objective:'Research goal',progress:'Progress and evidence',obstacle:'Blockers',plan:'Priorities for the next seven days',next:'First action'}}
  };
  const finished=r=>({paper:['Verified'],gap:['Supported','Ruled out'],question:['Answered','Parked'],
    experiment:['Complete','Inconclusive'],publication:['Published','Declined'],review:['Reviewed']})[r.kind]?.includes(r.stage);
  const plain=value=>typeof value==='string'?value.trim():'';
  function clean(input){
    if(!Object.hasOwn(kinds,input?.kind)) throw Error('Unknown record type.');
    const spec=kinds[input.kind];
    const title=plain(input.title);
    if(!title||title.length>400) throw Error('Enter a title of up to 400 characters.');
    if(!spec.stages.includes(input.stage)) throw Error('Choose a valid stage.');
    const due=plain(input.due);
    if(due && (!/^\d{4}-\d\d-\d\d$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due)) throw Error('Check the target date.');
    const record={kind:input.kind,title,due,stage:input.stage,priority:input.priority==='High'?'High':'Normal'};
    for(const key of Object.keys(spec.fields)){
      record[key]=plain(input[key]);
      if(record[key].length>20000) throw Error(spec.fields[key]+' exceeds 20,000 characters.');
    }
    return record;
  }
  return {kinds,finished,clean};
})();
if(typeof module!=='undefined') module.exports=LabSchema;
