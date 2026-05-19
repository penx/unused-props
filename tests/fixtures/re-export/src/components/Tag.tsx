interface TagProps {
  label: string;
  removable?: boolean;
}

export const Tag = (props: TagProps) => {
  return <span>{props.label}</span>;
};
