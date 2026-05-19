interface CardProps {
  title: string;
  elevation: 0 | 1 | 2;
}

export const Card = (props: CardProps) => {
  return <div data-elevation={props.elevation}>{props.title}</div>;
};
