import {Fragment} from "react";
import {Select,SelectContent,SelectTrigger,SelectValue,SelectGroup,SelectLabel,SelectSeparator,SelectItem} from "@/components/ui/select";
import {selectOptions} from "../../src/ui/select.states";
export function Fixture({state:s}){
  return <Select defaultValue={s.value} defaultOpen={s.open} disabled={s.disabled}>
    <SelectTrigger data-testid={s.id} aria-label="Provider" aria-invalid={s.invalid||undefined} className="w-56">
      <SelectValue placeholder={s.placeholder}>{v=>selectOptions.find(o=>o.value===v)?.title??s.placeholder}</SelectValue>
    </SelectTrigger>
    <SelectContent>{[...new Set(selectOptions.map(o=>o.group))].map((g,i)=><Fragment key={g}>
      {i>0&&<SelectSeparator/>}<SelectGroup><SelectLabel>{g}</SelectLabel>
      {selectOptions.filter(o=>o.group===g).map(o=><SelectItem key={o.value} value={o.value} disabled={o.disabled} data-testid={`${s.id}-item-${o.value}`}>{o.title}</SelectItem>)}
      </SelectGroup></Fragment>)}</SelectContent></Select>;
}
