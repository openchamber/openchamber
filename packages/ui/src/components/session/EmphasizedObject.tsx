import React from 'react';

const OBJECT_MARK = '\u0000';

export function EmphasizedObject({ name, text }: { name: string; text: (mark: string) => string }) {
  return text(OBJECT_MARK).split(OBJECT_MARK).map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 ? <strong dir="auto" className="font-medium text-foreground [overflow-wrap:anywhere]">{name}</strong> : null}
      {part}
    </React.Fragment>
  ));
}
