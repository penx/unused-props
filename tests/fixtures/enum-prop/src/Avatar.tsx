export enum Size {
  S = "s",
  M = "m",
  L = "l",
}

interface AvatarProps {
  name: string;
  size: Size;
}

export const Avatar = (props: AvatarProps) => {
  return <span data-size={props.size}>{props.name}</span>;
};
