(() => {
  const box = element => {
    const {x, y, width, height} = element.getBoundingClientRect();
    return {x, y, width, height};
  };
  const visible = element => {
    const {width, height} = box(element);
    return width > 0 && height > 0 && getComputedStyle(element).visibility === 'visible';
  };
  const fiberKey = element => Object.keys(element).find(key => key.startsWith('__reactFiber$'));
  function currentFiber(element) {
    let fiber = element[fiberKey(element)];
    if (!fiber) return null;
    let root = fiber;
    while (root.return) root = root.return;
    return root === root.stateNode?.current ? fiber : fiber.alternate;
  }
  function names(fiber) {
    const type = fiber.elementType;
    if (Object(type) !== type) return [];
    return [type.displayName, type.name, type.type?.displayName, type.type?.name,
      type.render?.displayName, type.render?.name].filter(Boolean);
  }
  function boundary(target) {
    const roots = [];
    if (target.selector) {
      for (const element of document.querySelectorAll(target.selector)) {
        if (visible(element) && currentFiber(element)) roots.push(element);
      }
    } else {
      const owners = new Map();
      for (const element of document.querySelectorAll('body *')) {
        if (!visible(element)) continue;
        let owner = currentFiber(element)?.return;
        while (owner && !names(owner).includes(target.component)) owner = owner.return;
        if (!owner) continue;
        const key = owners.has(owner.alternate) ? owner.alternate : owner;
        const nodes = owners.get(key) ?? [];
        if (!nodes.some(parent => parent.contains(element))) nodes.push(element);
        owners.set(key, nodes);
      }
      for (const nodes of owners.values()) roots.push(...nodes);
    }
    if (roots.length > 1) throw Error('Ambiguous visible React root: use a precise CSS selector');
    return roots[0];
  }
  function measure(target) {
    const node = boundary(target);
    if (!node) return null;
    const legacy=window.captureLegacySemantics;
    const controls = legacy?'button,input,textarea,select,a[href],label,[role],[aria-selected],[tabindex]':captureAccessibility.selector;
    const elements = [node, ...node.querySelectorAll(controls)].filter(visible);
    let owner = currentFiber(node);
    const components = [];
    for (; owner; owner = owner.return) {
      const [name] = names(owner);
      if (name) components.push(name);
    }
    return {rect:box(node), components, controls:elements.map(element => ({
      tag:element.tagName, role:element.getAttribute('role'), text:element.innerText ?? '',
      label:element.getAttribute('aria-label'), ariaChecked:element.getAttribute('aria-checked'),
      ariaSelected:element.getAttribute('aria-selected'), ariaDisabled:element.getAttribute('aria-disabled'),
      ariaExpanded:element.getAttribute('aria-expanded'), ariaPressed:element.getAttribute('aria-pressed'),
      focused:element === document.activeElement, disabled:element.matches(':disabled'),
      checked:element.checked ?? null, value:element.value ?? null, box:box(element),
      ...(!legacy&&{accessibility:captureAccessibility.read(element)}),
      selection:element === document.activeElement && Number.isInteger(element.selectionStart)
        ? [element.selectionStart,element.selectionEnd] : null,
    }))};
  }
  function hideCaret() {
    const style=document.createElement('style');
    // Keep the visible toast ring at the same frame across independent clocks.
    style.textContent='input,textarea,[contenteditable]{caret-color:transparent!important}'+
      '[data-sonner-toast].oc-toast-timed .oc-toast-ring{animation-play-state:paused!important}';
    document.head.append(style);
  }
  window.flowCapture = {boundary,measure,hideCaret};
})();
