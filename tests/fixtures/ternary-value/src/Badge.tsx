interface BadgeProps {
  label: string;
  priority: "primary" | "secondary";
}

export const Badge = (props: BadgeProps) => {
  return <span data-priority={props.priority}>{props.label}</span>;
};
