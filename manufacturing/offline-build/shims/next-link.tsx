import React from 'react';
import { toHash } from './router';
type Props = React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean; scroll?: boolean; replace?: boolean };
const Link = React.forwardRef<HTMLAnchorElement, Props>(function Link({ href, prefetch, scroll, replace, ...rest }, ref) {
  return <a ref={ref} href={toHash(href)} {...rest} />;
});
export default Link;
