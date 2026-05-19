import type { ReactNode } from "react";

interface WrapperProps {
  children: ReactNode;
  title: string;
  subtitle?: string;
}

export const Wrapper = (props: WrapperProps) => {
  return (
    <section>
      <h2>{props.title}</h2>
      <div>{props.children}</div>
    </section>
  );
};
