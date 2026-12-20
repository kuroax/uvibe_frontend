import { PHASE_DEVELOPMENT_SERVER } from 'next/constants.js';

export default function nextConfig(phase) {
  const port = process.env.UVIBE_LOCAL_API_PORT;
  if (phase !== PHASE_DEVELOPMENT_SERVER || port === undefined) {
    return {};
  }

  if (!/^[0-9]{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('UVIBE_LOCAL_API_PORT must be an integer from 1 to 65535');
  }

  const upstream = `http://127.0.0.1:${Number(port)}`;
  const uuid = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
  const conversion = `/api/uvibe/conversions/:id(${uuid})`;

  return {
    async rewrites() {
      return [
        { source: '/api/uvibe/conversions', destination: `${upstream}/conversions` },
        { source: conversion, destination: `${upstream}/conversions/:id` },
        { source: `${conversion}/result`, destination: `${upstream}/conversions/:id/result` },
      ];
    },
  };
}
