interface BannerProps {
  variant: "info" | "warn";
  urgent?: boolean;
}

export const Banner = (props: BannerProps) => {
  return <div data-variant={props.variant} data-urgent={props.urgent} />;
};
