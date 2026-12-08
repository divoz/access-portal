// Deny by default, checked statically: every route the real app registers must
// carry exactly one access label, on the method (never the controller), and
// every permission it names must exist in the database.
//
// Built with DEMO_MODE=true so /auth/demo-login is included, and WITHOUT the
// test-only controller, whose unlabelled route exists on purpose.
import type { INestApplication } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { RequestMethod } from '@nestjs/common';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import {
  IS_AUTHENTICATED,
  IS_PUBLIC,
  readAccessLabels,
  REQUIRED_PERMISSIONS,
  type AccessLabels,
} from '../src/access/access.decorators.js';
import { createTestApp } from './helpers/app.js';

interface Route {
  name: string; // e.g. "POST auth/login (AuthController.login)"
  labels: AccessLabels;
}

const prisma = new PrismaClient();
let app: INestApplication;
let routes: Route[];
let labelledControllers: string[];

const joinPath = (...parts: string[]) =>
  parts
    .flatMap((p) => p.split('/'))
    .filter(Boolean)
    .join('/');

beforeAll(async () => {
  app = await createTestApp({ DEMO_MODE: 'true' });
  const scanner = new MetadataScanner();
  routes = [];
  labelledControllers = [];

  for (const module of app.get(ModulesContainer).values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype as
        (new (...args: never[]) => object) | null;
      if (!controller) continue;
      if (
        [IS_PUBLIC, IS_AUTHENTICATED, REQUIRED_PERMISSIONS].some((k) =>
          Reflect.hasMetadata(k, controller),
        )
      ) {
        labelledControllers.push(controller.name);
      }
      const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
      const proto = controller.prototype as Record<string, unknown>;
      for (const methodName of scanner.getAllMethodNames(proto)) {
        const handler = proto[methodName];
        if (typeof handler !== 'function') continue;
        const path: unknown = Reflect.getMetadata(PATH_METADATA, handler);
        if (path === undefined) continue; // not a route
        const verb =
          RequestMethod[
            Reflect.getMetadata(METHOD_METADATA, handler) as number
          ];
        routes.push({
          name: `${verb} ${joinPath(base, typeof path === 'string' ? path : JSON.stringify(path))} (${controller.name}.${methodName})`,
          labels: readAccessLabels(handler),
        });
      }
    }
  }
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

it('finds the known routes (so the scan itself works)', () => {
  const names = routes.map((r) => r.name.split(' (')[0]);
  expect(names).toEqual(
    expect.arrayContaining([
      'GET healthz',
      'POST auth/login',
      'POST auth/logout',
      'GET auth/me',
      'POST auth/demo-login',
      'GET catalog/systems',
      'POST requests',
      'GET requests/mine',
      'GET requests/:id',
      'POST requests/:id/cancel',
      'GET approvals',
      'POST requests/:id/decision',
      'GET grants/mine',
      'POST grants/:id/revoke',
    ]),
  );
});

it('gives every route exactly one access label', () => {
  const wrong = routes
    .map((r) => {
      const count =
        Number(r.labels.public) +
        Number(r.labels.authenticated) +
        Number((r.labels.permissions?.length ?? 0) > 0);
      return { name: r.name, count };
    })
    .filter((r) => r.count !== 1)
    .map(
      (r) => `${r.name}: ${r.count === 0 ? 'no label' : `${r.count} labels`}`,
    );
  expect(wrong).toEqual([]);
});

it('has no access labels on controllers, only on methods', () => {
  expect(labelledControllers).toEqual([]);
});

it('only names permissions that exist in the database', async () => {
  const used = new Set(routes.flatMap((r) => r.labels.permissions ?? []));
  const existing = new Set(
    (await prisma.permission.findMany({ select: { key: true } })).map(
      (p) => p.key,
    ),
  );
  expect([...used].filter((p) => !existing.has(p))).toEqual([]);
});
