import { Icon } from "./Icon";

interface AppProps {
  rest: { size?: number };
}

export const App = (props: AppProps) => (
  <>
    <Icon name="star" {...props.rest} />
    <Icon name="moon" />
  </>
);
