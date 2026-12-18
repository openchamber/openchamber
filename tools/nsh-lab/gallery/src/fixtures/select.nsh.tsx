import {selectOptions} from "./src/ui/select.states";
export function Fixture({Component,state:s}){
  return <Component testID={s.id} label="Provider" options={selectOptions} triggerClass="w-56"
    defaultValue={s.value} defaultOpen={s.open} disabled={s.disabled} invalid={s.invalid} placeholder={s.placeholder}/>;
}
