import {signal} from "nsh";

export function Fixture({Component,state}){
  const checked=signal(state.checked);
  return <Component testID={state.id} checked={checked()} label="Notifications" onChange={value=>checked.set(value)}/>;
}
