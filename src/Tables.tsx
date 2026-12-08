import { useState } from 'react';
import { ArrowDownLeft, ArrowLeft, ArrowRight, ArrowUpRight, CircleHelp, Package, RotateCcw, Zap } from 'lucide-react';
import { products, type Game, type Journal, type OperationType, type ProductId, type Stock } from './model';
import { count, money, PanelState, percent, SearchBox, useRemote } from './ui';

export const operationLabels: Record<OperationType, string> = {
  delivery: 'Поставка', sale: 'Продажа', payout: 'Вывод владельцу', expansion: 'Расширение',
};

export function Item({ id }: { id: ProductId }) {
  const product = products[id];
  return <span className="item"><span className={'product-icon product-' + id} aria-hidden="true">{product.icon}</span>
    <span><strong>{product.name}</strong><small>{product.group}</small></span></span>;
}

export function Inventory({ game, store, buy, configure }: {
  game: Game; store: number; buy: (id?: ProductId) => void; configure: (stock: Stock) => void;
}) {
  const [search, setSearch] = useState('');
  const [availability, setAvailability] = useState('');
  const query = new URLSearchParams({ storeId: String(store) });
  if (search.trim()) query.set('search', search.trim());
  if (availability) query.set('availability', availability);
  const remote = useRemote<Stock[]>('inventory?' + query, game.version);
  return <section className="panel data-panel">
    <div className="table-controls">
      <SearchBox value={search} onChange={setSearch} />
      <label className="compact-label">Наличие<select value={availability} onChange={event => setAvailability(event.target.value)}>
        <option value="">Любое</option><option value="in">В наличии</option><option value="out">Нет в наличии</option>
      </select></label>
    </div>
    {!remote.data ? <PanelState error={remote.error} retry={remote.retry} /> : remote.data.length === 0
      ? <PanelState empty>По этим фильтрам товаров нет.</PanelState>
      : <div className="table-scroll"><table>
        <thead><tr><th>Товар</th><th>Остаток</th><th>Закупка</th><th>Продажа</th><th>Автозакупка</th><th>Действие</th></tr></thead>
        <tbody>{remote.data.map(row => {
          const product = products[row.productId];
          return <tr key={row.productId}><td><Item id={row.productId} /></td>
            <td><span className={row.quantity > 0 ? 'status-pill' : 'status-pill neutral'}>{row.quantity} шт.</span></td>
            <td>{money(product.cost)}</td><td>{money(product.price)}</td>
            <td><button className={row.rule.enabled ? 'text-button active-rule' : 'text-button secondary-text'}
              aria-label={`Автозакупка: ${product.name}`} onClick={() => configure(row)}><Zap size={15} />
              {row.rule.enabled ? `≤ ${row.rule.threshold} → +${row.rule.batch}` : 'Настроить'}</button></td>
            <td><button className="button small" aria-label={`Закупить: ${product.name}`} onClick={() => buy(row.productId)}><Package size={15} /> Закупить</button></td>
          </tr>;
        })}</tbody>
      </table></div>}
  </section>;
}

export function Operations({ game }: { game: Game }) {
  const [search, setSearch] = useState('');
  const [storeId, setStore] = useState('');
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ page: String(page) });
  if (search.trim()) query.set('search', search.trim());
  if (storeId) query.set('storeId', storeId);
  if (type) query.set('type', type);
  if (from) query.set('from', from);
  if (to) query.set('to', to);
  const invalidRange = (from !== '' && Number(from) < 1) || (to !== '' && Number(to) < 1) || (from !== '' && to !== '' && Number(from) > Number(to));
  const remote = useRemote<Journal>(invalidRange ? 'operations' : 'operations?' + query, game.version);
  const journal = invalidRange ? undefined : remote.data;
  const pages = Math.ceil((journal?.count ?? 0) / 50);
  const filter = (update: (value: string) => void) => (value: string) => { setPage(1); update(value); };

  return <div className="stack">
    <section className="panel data-panel">
      <div className="table-controls journal-filters">
        <SearchBox value={search} onChange={filter(setSearch)} />
        <label className="compact-label">Точка<select value={storeId} onChange={event => filter(setStore)(event.target.value)}>
          <option value="">Все точки</option>{game.stores.map(store => <option value={store.id} key={store.id}>{store.name}</option>)}
        </select></label>
        <label className="compact-label">Операция<select value={type} onChange={event => filter(setType)(event.target.value)}>
          <option value="">Все операции</option>{Object.entries(operationLabels).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select></label>
        <label className="compact-label day-field">С дня<input type="number" min="1" max="1000000" value={from} placeholder="1"
          onChange={event => filter(setFrom)(event.target.value)} /></label>
        <label className="compact-label day-field">По день<input type="number" min="1" max="1000000" value={to} placeholder={String(game.day)}
          onChange={event => filter(setTo)(event.target.value)} /></label>
      </div>
      {invalidRange ? <PanelState error="Укажите положительный диапазон дней по возрастанию." />
        : !journal ? <PanelState error={remote.error} retry={remote.retry} />
          : <>
            <div className="journal-totals" aria-label="Итоги выборки">
              <div><small>Выручка</small><strong>{money(journal.totals.revenue)}</strong></div>
              <div><small>Закупки</small><strong>{money(journal.totals.purchases)}</strong></div>
              <div><small>Расширение</small><strong>{money(journal.totals.expansion)}</strong></div>
              <div><small>Вывод владельцу</small><strong>{money(journal.totals.payout)}</strong></div>
              <div><small>Изменение кассы</small><strong>{money(journal.totals.cashChange)}</strong></div>
            </div>
            {journal.rows.length === 0 ? <PanelState empty>{journal.count ? 'Выберите предыдущую страницу.' : 'В журнале пока нет операций по этим фильтрам.'}</PanelState>
              : <div className="table-scroll journal-scroll" tabIndex={0} aria-label="Записи журнала"><table className="journal-table">
                <thead><tr><th>Операция</th><th>День</th><th>Точка</th><th>Товар</th><th>Остаток</th><th>Касса</th></tr></thead>
                <tbody>{journal.rows.map(row => <tr key={row.id}>
                  <td><span className="operation-type">{row.type === 'sale' ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
                    <span><strong>{operationLabels[row.type]}</strong><small>№ {row.id}{row.source === 'automation' ? ' · Автозакупка' : row.source === 'simulation' ? ' · Симуляция' : ''}</small></span></span></td>
                  <td>{row.day}</td><td>{game.stores.find(store => store.id === row.storeId)?.name}</td>
                  <td>{row.productId ? <>{products[row.productId].name}<small className="table-detail">{row.quantity} шт. × {money(row.unitPrice ?? 0)}</small></> : '—'}</td>
                  <td>{row.stockChange ? `${row.stockChange > 0 ? '+' : ''}${row.stockChange} шт.` : '—'}</td>
                  <td className={row.cashChange > 0 ? 'gain' : 'loss'}>{row.cashChange > 0 ? '+' : ''}{money(row.cashChange)}</td>
                </tr>)}</tbody>
              </table></div>}
            {journal.count > 0 && <div className="pagination">
              <span>{count(journal.count)} записей · страница {page} из {pages}</span>
              <div><button className="icon-button" aria-label="Предыдущая страница" disabled={page === 1} onClick={() => setPage(page - 1)}><ArrowLeft size={18} /></button>
                <button className="icon-button" aria-label="Следующая страница" disabled={page >= pages} onClick={() => setPage(page + 1)}><ArrowRight size={18} /></button></div>
            </div>}
          </>}
    </section>
    {journal && <div className="panel reconciliation"><CircleHelp size={20} /><div><strong>Сверка кассы сети за период</strong>
      <p>На начало <b>{money(journal.openingCash)}</b> · на конец <b>{money(journal.closingCash)}</b>.
        На кассу влияют выручка, закупки, расширение и вывод владельцу. Поиск, точка и тип меняют итоги выборки выше.</p></div></div>}
  </div>;
}

export function DemandView({ game, store, reset }: { game: Game; store: number; reset: () => void }) {
  const rows = game.demand.filter(row => row.storeId === store);
  const sampleDay = rows[0]?.sampleDay;
  const sampleSize = rows.reduce((total, row) => total + row.requests, 0);
  return <div className="stack">
    <section className="panel demand-panel">
      <div className="panel-title"><div><h2>Вероятность запроса</h2>
        <p>{sampleDay ? `День ${sampleDay} · ${sampleSize} запросов при последнем пересчёте` : 'Начальные веса · по 1/6 на каждый товар'}</p></div>
        <button className="button small" onClick={reset}><RotateCcw size={15} /> Сбросить веса</button></div>
      <div className="table-scroll"><table className="demand-table">
        <thead><tr><th>Товар</th><th>Запросы</th><th>До</th><th>Текущий вес</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.productId}><td><Item id={row.productId} /></td>
          <td>{sampleDay ? row.requests : '—'}</td><td>{percent(row.previous)}</td>
          <td><div className="demand-weight"><div className="weight-track" aria-hidden="true"><div style={{ width: `${row.weight * 100}%` }} /></div>
            <strong>{percent(row.weight)}</strong></div></td>
        </tr>)}</tbody>
      </table></div>
    </section>
    <div className="panel reconciliation"><CircleHelp size={20} /><div><strong>Как меняется спрос</strong>
      <p>После закрытия дня с пятью или более запросами новый вес складывается из 75% прежнего веса и 25% доли запросов на товар.
        Запросы на товары, которых не было в наличии, тоже учитываются.</p></div></div>
  </div>;
}
