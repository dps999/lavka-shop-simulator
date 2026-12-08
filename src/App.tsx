import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDownToLine, ArrowRight, BarChart3, CalendarDays, Check, ChevronDown, ChevronRight, CircleAlert,
  Clock3, Coins, FastForward, LayoutDashboard, LockKeyhole, Package, Plus,
  ReceiptText, ShoppingBasket, Store as StoreIcon, TrendingUp, UsersRound, X, Zap,
} from 'lucide-react';
import { ApiError, describeError, read, send } from './api';
import { catalog, milestones, products, type Command, type Envelope, type Game, type Outcome, type ProductId, type Stock } from './model';
import { Scene } from './Scene';
import { DemandView, Inventory, Operations } from './Tables';
import { count, Modal, money, PanelState } from './ui';

const tabs = [
  { id: 'dashboard', title: 'Обзор', icon: LayoutDashboard },
  { id: 'inventory', title: 'Товары', icon: Package },
  { id: 'journal', title: 'Журнал', icon: ReceiptText },
  { id: 'demand', title: 'Спрос', icon: BarChart3 },
] as const;
type Tab = (typeof tabs)[number]['id'];
type Dialog = { kind: 'buy'; product?: ProductId } | { kind: 'automation'; stock: Stock }
  | { kind: 'days' | 'payout' | 'reset' };

declare global {
  interface Window { render_game_to_text?: () => string }
}

export function App() {
  const [game, setGame] = useState<Game>();
  const [initialError, setInitialError] = useState('');
  const [tab, setTab] = useState<Tab>('dashboard');
  const [storeId, setStoreId] = useState(1);
  const [dialog, setDialog] = useState<Dialog>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<Envelope | null>(null);
  const inFlight = useRef(false);

  async function load() {
    setInitialError('');
    try { setGame(await read<Game>('game')); }
    catch (error) { setInitialError(describeError(error)); }
  }

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    window.render_game_to_text = () => JSON.stringify({
      tab, storeId, dialog: dialog?.kind ?? null, busy, error, outcome, game: game && {
        day: game.day, stage: game.stage, cash: game.cash, stores: game.stores, pending: game.pending,
        today: game.today, stock: game.stock, sales: game.totals.sales, operationCount: game.operationCount,
      },
    });
    return () => { delete window.render_game_to_text; };
  }, [game, tab, storeId, dialog, busy, outcome, error]);

  async function submit(command: Command) {
    if (!game || inFlight.current) return false;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setOutcome(undefined);
    const previous = request.current;
    const envelope = previous && JSON.stringify(previous.command) === JSON.stringify(command)
      ? previous : { id: crypto.randomUUID(), version: game.version, command };
    request.current = envelope;
    try {
      const result = await send(envelope);
      setGame(result.game);
      setOutcome(result.outcome);
      request.current = null;
      return true;
    } catch (error) {
      setError(describeError(error));
      if (error instanceof ApiError && error.code !== 'NETWORK' && error.code !== 'SERVER_ERROR') {
        request.current = null;
        if (error.code === 'STALE_STATE') {
          try { setGame(await read<Game>('game')); }
          catch (refreshError) { setError(describeError(refreshError)); }
        }
      }
      return false;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const navigate = (next: Tab) => {
    setTab(next);
    setError('');
    setOutcome(undefined);
    window.scrollTo({ top: 0 });
  };
  const showDialog = (next: Dialog) => { setError(''); setDialog(next); };
  const closeDialog = () => { if (!inFlight.current) { setError(''); setDialog(undefined); } };
  const submitDialog = async (command: Command) => {
    if (await submit(command)) setDialog(undefined);
  };
  const store = game?.stores.find(item => item.id === storeId) ?? game?.stores[0];
  const heading = tab === 'dashboard' ? store?.name ?? 'Обзор' : tabs.find(item => item.id === tab)?.title;

  return <div className="shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('dashboard')} aria-label="Лавка, на обзор">
        <span className="brand-icon"><StoreIcon size={24} strokeWidth={2.2} /></span>
        <span><strong>Лавка<span>.</span></strong><small>Симулятор магазина</small></span>
      </button>
      <nav aria-label="Разделы игры">
        {tabs.map(item => <button key={item.id} className={tab === item.id ? 'nav-item selected' : 'nav-item'}
          aria-current={tab === item.id ? 'page' : undefined} onClick={() => navigate(item.id)}>
          <item.icon size={19} strokeWidth={1.85} /><span>{item.title}</span>{tab === item.id && <ChevronRight className="nav-arrow" size={15} />}
        </button>)}
      </nav>
      {game && <div className="sidebar-stage">
        <span className="sidebar-stage-icon"><TrendingUp size={18} /></span>
        <span><strong>{milestones[game.stage - 1].title}</strong><small>Этап {game.stage} из 3</small></span>
      </div>}
    </aside>
    <div className="body">
      <header className="topbar">
        <div className="breadcrumb"><StoreIcon size={17} /><span>Мой бизнес</span><ChevronRight size={14} /><strong>{tabs.find(item => item.id === tab)?.title}</strong></div>
        {game && <div className="top-actions">
          <label className="store-picker"><StoreIcon size={15} /><select aria-label="Торговая точка" value={storeId}
            onChange={event => { setStoreId(Number(event.target.value)); setError(''); setOutcome(undefined); }}>
            {game.stores.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select><ChevronDown size={14} /></label>
          <span className="day-chip"><CalendarDays size={16} /> День {game.day}</span>
        </div>}
      </header>
      <main className="main">
        {!game || !store ? <div className="panel"><PanelState error={initialError} retry={() => void load()} /></div>
          : <>
            <div className="page-heading">
              <div><h1>{heading}</h1>
                {tab === 'dashboard' && <p>Закупайте товары, обслуживайте покупателей и развивайте свою точку.</p>}
                {tab === 'inventory' && <p>Остатки, цены и автозакупка в точке «{store.name}».</p>}
                {tab === 'journal' && <p>Проверяйте движение товаров и денег по всем точкам.</p>}
                {tab === 'demand' && <p>Что ищут покупатели в точке «{store.name}».</p>}
              </div>
              {tab === 'dashboard' && <button className="button sim-button" disabled={busy || Boolean(game.pending)}
                onClick={() => showDialog({ kind: 'days' })}><FastForward size={17} /> Прогон дней</button>}
              {tab === 'inventory' && <button className="button primary" onClick={() => showDialog({ kind: 'buy' })}><Plus size={18} /> Принять поставку</button>}
            </div>
            {error && !dialog && <div className="notice error-notice" role="alert"><CircleAlert size={20} /><span>{error}</span><button className="icon-button" aria-label="Скрыть ошибку" onClick={() => setError('')}><X size={16} /></button></div>}
            {outcome && <div className={'notice ' + (outcome.warnings.length ? 'warning-notice' : '')} role="status">
              {outcome.warnings.length ? <CircleAlert size={20} /> : <Check size={20} />}
              <div><strong>{outcome.message}</strong>
                {outcome.batch && <p>{count(outcome.batch.sales)} продаж · {count(outcome.batch.lost)} без товара · {count(outcome.batch.restocks)} автозакупок · {count(outcome.batch.operations)} записей</p>}
                {outcome.warnings.length > 0 && <details open={!outcome.batch}><summary>Пропущенные автозакупки ({outcome.warnings.length})</summary><ul>{outcome.warnings.map(warning => <li key={warning}>{warning}</li>)}</ul></details>}
              </div>
              <button className="icon-button" aria-label="Скрыть результат" onClick={() => setOutcome(undefined)}><X size={16} /></button>
            </div>}
            {tab === 'dashboard' && <Dashboard game={game} storeId={store.id} busy={busy} submit={submit}
              navigate={navigate} buy={() => showDialog({ kind: 'buy' })} payout={() => showDialog({ kind: 'payout' })} selectStore={() => {
                if (game.pending) setStoreId(game.pending.storeId);
              }} />}
            {tab === 'inventory' && <Inventory game={game} store={store.id}
              buy={product => showDialog({ kind: 'buy', product })}
              configure={stock => showDialog({ kind: 'automation', stock })} />}
            {tab === 'journal' && <Operations game={game} />}
            {tab === 'demand' && <DemandView game={game} store={store.id} reset={() => showDialog({ kind: 'reset' })} />}
            {dialog && <GameDialog dialog={dialog} game={game} storeId={store.id} busy={busy} error={error} close={closeDialog} submit={submitDialog} />}
          </>}
      </main>
    </div>
  </div>;
}

function Dashboard({ game, storeId, busy, submit, buy, payout, navigate, selectStore }: {
  game: Game; storeId: number; busy: boolean; submit: (command: Command) => Promise<boolean>;
  buy: () => void; payout: () => void; navigate: (tab: Tab) => void; selectStore: () => void;
}) {
  const stage = milestones[game.stage - 1];
  const next = milestones.find(item => item.stage === game.stage + 1);
  const pending = game.pending?.storeId === storeId ? game.pending : null;
  const stock = game.stock.filter(row => row.storeId === storeId);
  const requestedStock = stock.find(row => row.productId === pending?.productId)?.quantity ?? 0;
  const units = stock.reduce((total, row) => total + row.quantity, 0);
  const served = game.today[storeId] ?? 0;
  const dailyLimit = game.stage === 1 ? 20 : 40;
  const metrics = [
    { icon: Coins, label: 'Деньги в кассе', value: money(game.cash), unit: 'монет', caption: 'Общий баланс', color: 'green', className: 'cash-metric' },
    { icon: TrendingUp, label: 'Выручка сегодня', value: money(game.todayTotals.revenue), unit: 'монет', caption: 'По всем точкам', color: 'peach' },
    { icon: Package, label: 'Товары в наличии', value: count(units), unit: 'шт.', caption: 'В этой точке', color: 'blue' },
    { icon: ShoppingBasket, label: 'Продажи', value: count(game.totals.sales), unit: 'шт.', caption: 'За всё время', color: 'lilac' },
  ];

  return <div className="stack dashboard">
    <div className="metrics">{metrics.map(metric => <section key={metric.label} className={'panel metric ' + (metric.className ?? '')}>
      <div className="metric-label"><span className={'tile-icon ' + metric.color}><metric.icon size={19} strokeWidth={1.9} /></span>{metric.label}</div>
      <div className="metric-value">{metric.value} <span>{metric.unit}</span></div>
      <div className="metric-caption">{metric.caption}
        {metric.className && <button className="text-button withdrawal" onClick={payout} aria-label="Вывести деньги" title="Вывести деньги"><ArrowDownToLine size={15} /></button>}
      </div>
    </section>)}</div>
    <div className="game-grid">
      <section className="panel scene-panel">
        <div className="panel-title"><div><h2>Торговая точка</h2><p>{game.stores.find(item => item.id === storeId)?.name}</p></div>
          <span className="status-pill"><span className="status-dot" />{stage.title}</span>
        </div>
        <Scene stage={game.stage} customer={Boolean(pending)} store={storeId} />
        <div className="scene-footer">
          <div className="traffic"><Clock3 size={16} /><span>Запросы сегодня <strong>{served} / {dailyLimit}</strong></span></div>
          <button className="text-button" disabled={busy || Boolean(game.pending)} onClick={() => void submit({ type: 'closeDay' })}>Закрыть день <ChevronRight size={16} /></button>
        </div>
      </section>
      <section className="panel counter-panel">
        <div className="panel-title"><div><h2>У прилавка</h2><p>Обслуживание покупателей</p></div></div>
        <div className="customer-box">
          {pending ? <>
            <span className={'customer-icon product-' + pending.productId} aria-hidden="true">{products[pending.productId].icon}</span>
            <strong>Покупатель ждёт</strong><span>Нужен товар «{products[pending.productId].name}»</span>
            <span className={requestedStock ? 'status-pill' : 'status-pill neutral'}>{requestedStock ? `${requestedStock} шт. в наличии` : 'Товара нет в наличии'}</span>
          </> : <>
            <span className="customer-icon"><UsersRound size={28} strokeWidth={1.6} /></span>
            <strong>{game.pending ? 'Покупатель в другой точке' : served >= dailyLimit ? 'Все покупатели обслужены' : 'У прилавка тихо'}</strong>
            <span>{game.pending ? 'Перейдите в нужную точку, чтобы обслужить его.' : served >= dailyLimit ? 'Закройте день, чтобы продолжить.' : 'Позовите покупателя, чтобы узнать, что ему нужно.'}</span>
          </>}
        </div>
        <div className="counter-actions">
          {pending ? <button className="button primary" disabled={busy} onClick={() => void submit({ type: 'serve' })}>
            <ShoppingBasket size={17} /> {requestedStock ? 'Провести продажу' : 'Зафиксировать потерянный спрос'}</button>
            : game.pending ? <button className="button primary" disabled={busy} onClick={selectStore}>Перейти к покупателю <ArrowRight size={17} /></button>
              : <button className="button primary" disabled={busy || served >= dailyLimit} onClick={() => void submit({ type: 'customer', storeId })}>
                <Plus size={19} /> Позвать покупателя</button>}
          <button className="button" disabled={busy} onClick={buy}><Package size={17} /> Принять поставку</button>
        </div>
      </section>
    </div>
    <section className="panel progression">
      <div className="panel-title"><div><h2>Развитие бизнеса</h2><p>{next ? `Следующий этап · ${next.sales} продаж и ${money(next.cost)} монет в кассе` : 'Две точки работают в одной торговой сети.'}</p></div>
        {next && <button className="button small" onClick={() => void submit({ type: 'expand' })} disabled={busy || Boolean(game.pending) || game.cash < next.cost || game.totals.sales < next.sales}>Расширить <ArrowRight size={16} /></button>}
      </div>
      <div className="milestones">{milestones.map(item => <div key={item.stage} className={'milestone ' + (item.stage === stage.stage ? 'current' : '')}>
        <span className="milestone-icon">{item.stage < stage.stage ? <Check size={17} /> : item.stage > stage.stage ? <LockKeyhole size={15} /> : <StoreIcon size={18} />}</span>
        <div><strong>{item.title}</strong><small>{item.stage === 1 ? 'Стартовая точка' : item.stage === 2 ? 'До 40 покупателей в день' : 'Две торговые точки'}</small></div>
      </div>)}</div>
    </section>
    {game.operationCount > 0 && <button className="text-button journal-link" onClick={() => navigate('journal')}>Открыть журнал операций <ArrowRight size={16} /></button>}
  </div>;
}

function GameDialog({ dialog, game, storeId, busy, error, close, submit }: {
  dialog: Dialog; game: Game; storeId: number; busy: boolean; error: string;
  close: () => void; submit: (command: Command) => Promise<void>;
}) {
  const [product, setProduct] = useState<ProductId>(dialog.kind === 'buy' ? dialog.product ?? catalog[0].id : catalog[0].id);
  const [quantity, setQuantity] = useState('8');
  const [payout, setPayout] = useState('10');
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [enabled, setEnabled] = useState(dialog.kind === 'automation' ? dialog.stock.rule.enabled : false);
  const [threshold, setThreshold] = useState(dialog.kind === 'automation' ? String(dialog.stock.rule.threshold) : '3');
  const [batch, setBatch] = useState(dialog.kind === 'automation' ? String(dialog.stock.rule.batch) : '8');
  const titles = { buy: 'Принять поставку', payout: 'Вывести деньги', days: 'Прогон дней', automation: 'Автозакупка', reset: 'Сбросить веса спроса' };
  const payoutCents = Math.round(Number(payout) * 100);
  const cost = Number(quantity) * products[product].cost;
  const submitLabel = { buy: 'Принять поставку', payout: 'Вывести', days: 'Запустить прогон', automation: 'Сохранить правило', reset: 'Сбросить веса' };
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    switch (dialog.kind) {
      case 'buy': void submit({ type: 'buy', storeId, productId: product, quantity: Number(quantity) }); break;
      case 'payout': void submit({ type: 'payout', amount: payoutCents }); break;
      case 'days': void submit({ type: 'simulate', days }); break;
      case 'automation': void submit({ type: 'rule', storeId: dialog.stock.storeId, productId: dialog.stock.productId, enabled, threshold: Number(threshold), batch: Number(batch) }); break;
      case 'reset': void submit({ type: 'resetDemand', storeId }); break;
    }
  }
  return <Modal title={titles[dialog.kind]} close={close}>
    <form className="dialog-form" onSubmit={onSubmit}>
      {dialog.kind === 'buy' && <>
        <label>Товар<select value={product} onChange={event => setProduct(event.target.value as ProductId)}>
          {catalog.map(item => <option value={item.id} key={item.id}>{item.name} · {money(item.cost)} / шт.</option>)}</select></label>
        <label>Количество<input type="number" min="1" max="999" required value={quantity} onChange={event => setQuantity(event.target.value)} /></label>
        <div className="dialog-summary"><span>Стоимость поставки</span><strong>{money(cost)} монет</strong></div>
      </>}
      {dialog.kind === 'payout' && <>
        <p>Сумма уйдёт из общей кассы и появится в журнале как вывод владельцу.</p>
        <label>Сумма в монетах<input type="number" min="0.01" max="1000000" step="0.01" required value={payout} onChange={event => setPayout(event.target.value)} /></label>
        <div className="dialog-summary"><span>Сейчас в кассе</span><strong>{money(game.cash)} монет</strong></div>
      </>}
      {dialog.kind === 'days' && <>
        <p>Покупатели посетят каждую открытую точку. Продажи и автозакупки появятся в журнале.</p>
        <fieldset className="day-options"><legend>Длительность</legend>
          {([1, 7, 30] as const).map(value => <label key={value} className={days === value ? 'chosen' : ''}>
            <input type="radio" name="days" value={value} checked={days === value} onChange={() => setDays(value)} />
            {value === 1 ? '1 день' : `${value} дней`}</label>)}
        </fieldset>
      </>}
      {dialog.kind === 'automation' && <>
        <p>{products[dialog.stock.productId].name} · {game.stores.find(store => store.id === dialog.stock.storeId)?.name}</p>
        <label className="checkbox"><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /> Включить автозакупку</label>
        <div className="input-row">
          <label>Порог остатка<input type="number" min="0" max="999" required value={threshold} onChange={event => setThreshold(event.target.value)} /></label>
          <label>Размер партии<input type="number" min="1" max="999" required value={batch} onChange={event => setBatch(event.target.value)} /></label>
        </div>
        <p className="hint"><Zap size={16} /> Если остаток не выше порога, лавка пробует купить одну партию.</p>
      </>}
      {dialog.kind === 'reset' && <p>У всех товаров снова будет одинаковая вероятность запроса. Для следующего пересчёта будут учтены запросы после сброса.</p>}
      {error && <div className="notice error-notice" role="alert"><CircleAlert size={18} />{error}</div>}
      <div className="dialog-actions"><button type="button" className="button" disabled={busy} onClick={close}>Отмена</button>
        <button type="submit" className="button primary" disabled={busy}>{busy ? 'Выполняем…' : submitLabel[dialog.kind]}</button></div>
    </form>
  </Modal>;
}
