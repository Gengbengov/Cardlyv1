import { renderToStaticMarkup } from 'react-dom/server.edge';
import { Overview, UserList } from '../src/admin';
import Account, { AccountId } from '../src/account';
import type { AdminOverview, AdminUsers } from '../src/admin-data';

export function renderPanel(stats: AdminOverview, list: AdminUsers) {
  return renderToStaticMarkup(<><Overview stats={stats} /><UserList users={list.users} revoke={async () => {}} /></>);
}

export function renderAccount(isAdmin: boolean, scope: string) {
  return renderToStaticMarkup(<>
    <Account user={{ email: 'owner@cardly.test', name: 'Owner' }} scope={scope} mail="off" isAdmin={isAdmin} onVerified={() => {}} />
    <AccountId scope={scope} />
  </>);
}
