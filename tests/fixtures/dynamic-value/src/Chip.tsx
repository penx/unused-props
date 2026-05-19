interface ChipProps {
  label: string;
  tone: "info" | "warn";
}

export const Chip = (props: ChipProps) => {
  return <span data-tone={props.tone}>{props.label}</span>;
};
