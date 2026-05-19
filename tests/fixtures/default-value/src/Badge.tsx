interface BadgeProps {
  label: string;
  priority?: "primary" | "secondary";
}

export const Badge = ({ label, priority = "primary" }: BadgeProps) => {
  return <span data-priority={priority}>{label}</span>;
};
