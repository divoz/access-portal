import {
  readAccessLabels,
  RequirePermission,
  type AccessLabels,
} from './access.decorators.js';
import type { Permission } from './permissions.js';

describe('RequirePermission', () => {
  it('refuses to be used with no permission', () => {
    const call = RequirePermission as unknown as () => MethodDecorator;
    expect(() => call()).toThrow(/at least one permission/);
  });

  it('refuses an unknown permission key', () => {
    expect(() => RequirePermission('audit:raed' as Permission)).toThrow(
      /unknown permission audit:raed/,
    );
  });

  it('stores the permissions, without duplicates, for guards to read', () => {
    class Example {
      @RequirePermission('request:decide', 'audit:read', 'audit:read')
      route() {}
    }
    const handler = Object.getOwnPropertyDescriptor(Example.prototype, 'route')!
      .value as object;
    const labels: AccessLabels = readAccessLabels(handler);
    expect(labels).toEqual({
      public: false,
      authenticated: false,
      permissions: ['request:decide', 'audit:read'],
    });
  });
});
