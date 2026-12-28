(el,sample)=>{
  const send=(text,html='')=>{
    const data=new DataTransfer();
    data.setData('text/plain',text);
    if(html)data.setData('text/html',html);
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  };
  send(sample);
  if(el.querySelectorAll('math').length!==9||el.querySelectorAll('.ub-boxed').length!==2)throw Error('Display math did not render');
  const fragment=String.raw`<h2>Experiment</h2><p>Use <strong>three cameras</strong> and <a href="https://example.org/p">the paper</a>.</p>
    <ul><li>Left arm<ul><li>Camera 1</li></ul></li><li>Right arm</li></ul>
    <table><tr><th>Input</th><th>Shape</th></tr><tr><td><b>RGB</b></td><td>3 × 224</td></tr></table>
    <p>Reward <span class="katex"><math><annotation encoding="application/x-tex">r_t^2</annotation></math><span class="katex-html">duplicate</span></span></p>
    <pre><button>Copy code</button><code class="language-python">import torch
if x &lt; 1:
    print(x)</code></pre>
    <div class="katex-display"><span data-latex="\frac{a}{b}"></span></div><hr><p>Done.</p>
    <img src="https://example.invalid/pixel"><script>alert(1)</script>`;
  send('fallback',fragment);
  if(!el.querySelector('h2')||!el.querySelector('td strong')||!el.querySelector('pre')||!el.querySelector('hr')||el.querySelectorAll('math').length!==11)throw Error('Missing formatted blocks');
  if(el.querySelector('script,img')||/duplicate|Copy code|fallback/.test(el.innerText))throw Error('Unexpected content');
  const untouched='[\n1,2,3\n]\n\n```text\n[\n\\frac{x}{y}\n]\n```';
  if(StudyClipboard.normalize(untouched)!==untouched)throw Error('Changed literal text');
}
