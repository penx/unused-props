interface IconProps {
  name: string;
  size?: number;
}

export const Icon = (props: IconProps) => {
  return <i data-icon={props.name} data-size={props.size} />;
};
