interface ToggleProps {
  label: string;
  disabled: boolean;
}

export const Toggle = (props: ToggleProps) => {
  return <button disabled={props.disabled}>{props.label}</button>;
};
