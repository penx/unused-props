interface ChipProps {
  label: string;
  variant: "info" | "warn" | "error";
}

export const Chip = (props: ChipProps) => {
  return <span data-variant={props.variant}>{props.label}</span>;
};
