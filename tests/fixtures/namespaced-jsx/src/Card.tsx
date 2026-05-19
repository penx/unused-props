import type { ReactNode } from "react";

interface TitleProps {
  children: ReactNode;
  subtitle?: string;
}

const Title = (props: TitleProps) => <h2>{props.children}</h2>;

interface BodyProps {
  children: ReactNode;
  align?: string;
}

const Body = (props: BodyProps) => <div>{props.children}</div>;

export const Card = { Title, Body };
