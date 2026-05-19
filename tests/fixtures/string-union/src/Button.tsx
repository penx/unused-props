interface ButtonProps {
  label: string;
  priority: "primary" | "secondary";
}

export const Button = (props: ButtonProps) => {
  return <button data-priority={props.priority}>{props.label}</button>;
};
