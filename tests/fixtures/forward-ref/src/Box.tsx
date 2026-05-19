import { forwardRef } from "react";

interface BoxProps {
  padding: string;
  margin?: string;
}

export const Box = forwardRef<HTMLDivElement, BoxProps>((props, ref) => {
  return <div ref={ref as never} style={{ padding: props.padding }} />;
});
