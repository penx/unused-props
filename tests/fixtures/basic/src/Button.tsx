interface ButtonProps {
  label: string;
  unused?: string;
}

export const Button = (props: ButtonProps) => {
  return <button>{props.label}</button>;
};
