import { NavLink, Outlet } from "react-router";
import { useApprovals } from "../approvals/queries";
import { navItemsFor } from "../auth/nav";
import { useLogout } from "../auth/useAuthMutations";
import { useMe } from "../auth/useMe";
import { initials } from "./initials";

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Sidebar layout from docs/screens. Rendered inside RequireAuth, so ['me'] has data. */
export function Layout() {
  const { data: me } = useMe();
  const logout = useLogout();

  const navItems = navItemsFor(me?.permissions ?? []);
  // Same cached list as the approvals page; not fetched without the link.
  const approvals = useApprovals({
    enabled: navItems.some((item) => item.to === "/approvals"),
  });
  const waiting = approvals.data?.requests.length ?? 0;

  if (!me) return null;

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex w-full shrink-0 flex-col border-b border-line bg-[#fafaf7] px-5 py-4 md:w-64 md:border-b-0 md:border-r md:py-8">
        <p className="px-2 text-xl font-bold">Access portal</p>

        <nav
          aria-label="Main"
          className="mt-4 flex flex-row gap-1 overflow-x-auto md:mt-8 md:flex-col"
        >
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              // /approvals/:id is still Approvals; /requests/new has its own link.
              end={item.to !== "/approvals"}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 whitespace-nowrap rounded-lg px-2 py-2 md:px-3 ${
                  isActive
                    ? "bg-brand-soft font-semibold text-brand-ink"
                    : "text-muted hover:text-ink"
                }`
              }
            >
              {item.label}
              {item.to === "/approvals" && waiting > 0 && (
                <span className="rounded-full bg-brand px-2 text-sm font-semibold text-white">
                  <span aria-hidden="true">{waiting}</span>
                  <span className="sr-only">{` ${waiting} waiting`}</span>
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto border-t border-line pt-5">
          <div className="flex items-center gap-3 px-2">
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand-ink"
            >
              {initials(me.name)}
            </span>

            <div className="min-w-0">
              <p className="truncate font-semibold">{me.name}</p>
              <p className="truncate text-sm text-muted">
                {me.roles.map(capitalise).join(" · ")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
            className="mt-4 w-full rounded-lg border border-line px-3 py-2 text-sm font-medium hover:bg-white disabled:opacity-60"
          >
            {logout.isPending ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 px-4 py-6 md:px-10 md:py-10">
        <Outlet />
      </main>
    </div>
  );
}
