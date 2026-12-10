import React from 'react';
import { asset } from './router';
export default function Image({ src, priority, unoptimized, fill, quality, placeholder, ...rest }: any) {
  return <img src={asset(String(src))} {...rest} />;
}
