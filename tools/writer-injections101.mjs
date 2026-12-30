import ts from 'typescript';

// Inspect injection boundaries as well as resolved calls. A structural port often
// has no concrete call target in the checker, especially after object spreading.
export function writerInjections(check, nodes, sites, edges, accept) {
 const writers=new Set();
 for(const {owner,method} of sites.values())
   if(/\.(writeFileSync|renameSync|appendFileSync)$/.test(method))writers.add(owner);
 // Only direct forwarding wrappers. General incoming paths are walked by the
 // main gate. Do not treat an entire subsystem as a synchronous function value.
 for(const callee of writers){
   for(const {from,call,kind} of edges.get(callee)??[]){
     if(kind!=='call'||ts.isSourceFile(from)||from.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword))continue;
     if(from.body===call||ts.isReturnStatement(call.parent)||from.body?.statements?.length===1)writers.add(from);
   }
 }
 const writerName=/^(?:default)?(?:atomic)?write(?:Json(?:Sync|File)?|TextSync)$/i;
 for(const node of nodes.keys()){
   if(!ts.isFunctionLike(node)||!node.body||node.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword))continue;
   if(writerName.test(node.name?.text??node.parent.name?.text))writers.add(node);
 }
 const resolve=(id)=>{
   const s=check.getSymbolAtLocation(id);
   return s?.flags & ts.SymbolFlags.Alias?check.getAliasedSymbol(s):s;
 };
 const tracked=new Map();
 function origin(expr,seen=new Set()){
   if(!expr||seen.has(expr))return;
   seen.add(expr);
   if(writers.has(expr))return expr;
   if(ts.isFunctionLike(expr)&&expr.body&&ts.isCallExpression(expr.body)){
     const call=expr.body.expression;
     if(writerName.test(call.name?.text??call.text))return expr;
   }
   if(ts.isAsExpression(expr)||ts.isNonNullExpression(expr)||ts.isParenthesizedExpression(expr)||ts.isSatisfiesExpression(expr))
     return origin(expr.expression,seen);
   if(ts.isConditionalExpression(expr))return origin(expr.whenTrue,seen)??origin(expr.whenFalse,seen);
   if(ts.isBinaryExpression(expr)&&['??','||'].includes(expr.operatorToken.getText()))
     return origin(expr.left,seen)??origin(expr.right,seen);
   if(ts.isShorthandPropertyAssignment(expr)){
     for(const d of check.getShorthandAssignmentValueSymbol(expr)?.declarations??[]){
       const fn=origin(d,seen);
       if(fn)return fn;
     }
     return;
   }
   if(ts.isVariableDeclaration(expr)||ts.isParameter(expr)||ts.isBindingElement(expr)||ts.isPropertyAssignment(expr)){
     if(ts.isBindingElement(expr)&&ts.isObjectBindingPattern(expr.parent)){
       const key=expr.propertyName??expr.name;
       const value=check.getTypeAtLocation(expr.parent).getProperty(key.text)?.valueDeclaration;
       if(value){const fn=origin(value,seen);if(fn)return fn}
     }
     return origin(expr.initializer,seen);
   }
   if(!ts.isIdentifier(expr)&&!ts.isPropertyAccessExpression(expr)&&!ts.isElementAccessExpression(expr))return;
   const id=expr.name??expr.argumentExpression??expr;
   if(id.text==='async')return;
   const sym=resolve(id);
   if(!sym)return;
   if(tracked.has(sym))return tracked.get(sym);
   for(const decl of sym.declarations??[]){
     const fn=origin(decl,seen);
     if(fn){tracked.set(sym,fn);return fn}
   }
 }
 const files=[...nodes.keys()].filter(n=>ts.isSourceFile(n));
 function walk(node,owner) {
   const injection=ts.isPropertyAssignment(node)||ts.isShorthandPropertyAssignment(node)||
      ((ts.isBindingElement(node)||ts.isParameter(node))&&node.initializer);
   if(injection){
     const target=origin(node);
     if(target)accept(owner,node,target,'inject');
   }
   if(ts.isCallExpression(node)){
     const expr=node.expression;
     const name=expr.name?.text??expr.text;
     const target=origin(expr);
     if(!target && writerName.test(name))accept(owner,node,null,'port');
     else if(target && ts.isBindingElement(resolve(expr.name??expr)?.valueDeclaration??expr))accept(owner,node,target,'destructure');
   }
   const next=ts.isFunctionLike(node)&&node.body?node:owner;
   ts.forEachChild(node,c=>walk(c,next));
 }
 for(const file of files)walk(file,file);
}
