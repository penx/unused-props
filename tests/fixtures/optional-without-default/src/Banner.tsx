interface BannerProps {
  message: string;
  tone?: "info" | "warn";
}

export const Banner = (props: BannerProps) => {
  return <div data-tone={props.tone}>{props.message}</div>;
};
