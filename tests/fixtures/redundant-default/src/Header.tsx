import type { ReactNode } from "react";

interface HeaderProps {
  children: ReactNode;
  prefix?: string;
}

export const Header = ({ children, prefix = "Hello, " }: HeaderProps) => {
  return (
    <h1>
      {prefix}
      {children}
    </h1>
  );
};
