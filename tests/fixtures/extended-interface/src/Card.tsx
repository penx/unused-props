import type { HTMLAttributes } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  title: string;
  subtitle?: string;
}

export const Card = (props: CardProps) => {
  return <div className={props.className}>{props.title}</div>;
};
