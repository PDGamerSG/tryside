/** Runs before anything else on the page: notes the last button marked data-early that was pressed. See components/site/early.tsx. */
export const EARLY = `(()=>{let b=null;const f=(e)=>{const x=e.target.closest&&e.target.closest("[data-early]");if(x)b=x};addEventListener("click",f,true);window.earlyTap=()=>{removeEventListener("click",f,true);const x=b;b=null;return x}})()`;
