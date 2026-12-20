export const ANNOTATION_CLOSE_CSS = [
  "'.editor button.close-corner{position:absolute;top:-4px;inset-inline-start:-4px;z-index:1;width:20px;height:20px;border-radius:999px;border:1px solid ' + THEME.border + ';background:' + THEME.glassSurface + ';-webkit-backdrop-filter:' + THEME.glassFilter + ';backdrop-filter:' + THEME.glassFilter + ';box-shadow:0 4px 12px rgba(0,0,0,.22);color:' + THEME.mutedText + ';opacity:0;transform:scale(.75);pointer-events:none;transition:opacity 150ms,transform 150ms,color 150ms}'",
  "'.editor button.close-corner.visible{opacity:1;transform:scale(1);pointer-events:auto}'",
  "'.editor button.close-corner:hover{color:' + THEME.text + '}'",
  "'.editor button.close-corner svg{width:12px;height:12px}'",
].join(',\n    ');

export const ANNOTATION_EDITOR_SETUP = `  var editor = document.createElement('div');
  editor.className = 'editor';
  shadow.appendChild(editor);

  var comment = document.createElement('textarea');
  comment.rows = 1;
  comment.placeholder = LABELS.commentPlaceholder;
  var submit = document.createElement('button');
  submit.type = 'button';
  // Icon-only attach button (Remix attachment-2), matching the chat comment
  // input; the localized label stays available to assistive tech.
  submit.setAttribute('aria-label', LABELS.submit);
  submit.title = LABELS.submit;
  submit.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.8287 7.75737L9.1718 13.4142C8.78127 13.8047 8.78127 14.4379 9.1718 14.8284C9.56232 15.219 10.1955 15.219 10.586 14.8284L16.2429 9.17158C17.4144 8.00001 17.4144 6.10052 16.2429 4.92894C15.0713 3.75737 13.1718 3.75737 12.0002 4.92894L6.34337 10.5858C4.39075 12.5384 4.39075 15.7042 6.34337 17.6569C8.29599 19.6095 11.4618 19.6095 13.4144 17.6569L19.0713 12L20.4855 13.4142L14.8287 19.0711C12.095 21.8047 7.66283 21.8047 4.92916 19.0711C2.19549 16.3374 2.19549 11.9053 4.92916 9.17158L10.586 3.51473C12.5386 1.56211 15.7045 1.56211 17.6571 3.51473C19.6097 5.46735 19.6097 8.63317 17.6571 10.5858L12.0002 16.2427C10.8287 17.4142 8.92916 17.4142 7.75759 16.2427C6.58601 15.0711 6.58601 13.1716 7.75759 12L13.4144 6.34316L14.8287 7.75737Z" fill="currentColor"/></svg>';
  var closeEditor = document.createElement('button');
  closeEditor.type = 'button';
  closeEditor.className = 'close-corner';
  closeEditor.disabled = true;
  closeEditor.tabIndex = -1;
  closeEditor.setAttribute('aria-hidden', 'true');
  closeEditor.setAttribute('aria-label', LABELS.cancel || 'Cancel');
  closeEditor.title = LABELS.cancel || 'Cancel';
  closeEditor.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11.9997 10.5865L16.9495 5.63672L18.3637 7.05093L13.4139 12.0007L18.3637 16.9504L16.9495 18.3646L11.9997 13.4149L7.04996 18.3646L5.63574 16.9504L10.5855 12.0007L5.63574 7.05093L7.04996 5.63672L11.9997 10.5865Z" fill="currentColor"/></svg>';
  var syncCloseEditor = function () {
    var hasText = comment.value.trim().length > 0;
    closeEditor.classList.toggle('visible', hasText);
    closeEditor.disabled = !hasText;
    closeEditor.tabIndex = hasText ? 0 : -1;
    closeEditor.setAttribute('aria-hidden', hasText ? 'false' : 'true');
  };
  closeEditor.addEventListener('click', function (event) {
    event.stopPropagation();
    if (voicePhase !== 'idle') { submitAfterVoice = false; askApp(event, 'cancel'); }
    finish(voiceBox && event.isTrusted ? { discarded: true } : null);
  });
  editor.append(closeEditor, comment, submit);`;
