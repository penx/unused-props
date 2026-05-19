interface FieldProps {
  value: 1 | undefined | null | "example";
}

export const Field = (props: FieldProps) => {
  return <span data-value={String(props.value)} />;
};
