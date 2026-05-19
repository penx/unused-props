import type { HTMLAttributes } from "react";

type PillProps = {
  label: string;
  tone?: string;
} & HTMLAttributes<HTMLSpanElement>;

export const Pill = (props: PillProps) => {
  return <span className={props.className}>{props.label}</span>;
};
