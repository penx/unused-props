interface CardProps {
  title: string;
  tone: "info" | "warn" | "error";
}

export const Card = (props: CardProps) => {
  return <div data-tone={props.tone}>{props.title}</div>;
};
