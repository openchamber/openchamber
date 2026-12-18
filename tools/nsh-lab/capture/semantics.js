(() => {
  const aria=['checked','expanded','pressed','selected','disabled','hidden','required','invalid',
    'readonly','current','haspopup','live','busy','orientation','level','valuemin','valuemax','valuenow','valuetext'];
  const selector=['button','input','textarea','select','option','a[href]','label','[role]','[tabindex]',
    '[aria-label]','[aria-labelledby]',...aria.map(key=>`[aria-${key}]`)].join(',');
  function references(element,attribute) {
    const ids=element.getAttribute(attribute)?.trim();
    return ids?ids.split(/\s+/).map(id=>element.ownerDocument.getElementById(id)?.textContent?.trim()??null):null;
  }
  function read(element) {
    return {
      nativeChecked:element.matches('input[type=checkbox],input[type=radio]')?element.checked:null,
      indeterminate:element.matches('input[type=checkbox]')?element.indeterminate:null,
      nativeSelected:element.matches('option')?element.selected:null,
      nativeRequired:element.required??null,nativeReadonly:element.readOnly??null,
      title:element.getAttribute('title'),alt:element.getAttribute('alt'),
      inputType:element.matches('input')?element.type:null,tabIndex:element.tabIndex,
      labels:element.labels?[...element.labels].map(label=>label.textContent.trim()):null,
      labelledBy:references(element,'aria-labelledby'),describedBy:references(element,'aria-describedby'),
      inert:!!element.closest('[inert]'),hiddenFromAccessibility:!!element.closest('[aria-hidden=true]'),
      aria:Object.fromEntries(aria.map(key=>[key,element.getAttribute(`aria-${key}`)])),
    };
  }
  window.captureAccessibility={read,selector};
})();
