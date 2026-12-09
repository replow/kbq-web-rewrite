import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSettings } from '../context';
import { SettingsApiError, type PancakeCreds, type PancakeStore } from '../types';
import { Badge, Callout, Card, ConfirmDialog, Field } from '../ui';

const PANCAKE_DASHBOARD_URL = 'https://pancake.waffo.ai/merchant/dashboard';
const errText = (e: unknown, d: string) => (e instanceof Error && e.message ? e.message : d);

/**
 * Waffo Pancake 绑定流程（原版 integrations/waffo-pancake-settings-section.tsx）：
 * 1. 输入商户 ID + API 私钥（私钥只写；都不改时后端回落到已保存凭据）→ GET catalog 校验凭据并列出店铺/商品；
 * 2. 新建一对「店铺 + 商品」（POST pair）或从已有目录中选择；
 * 3. POST save 一次写入 5 个 Pancake 选项（这是唯一的写入端点，不走通用 PUT /api/option/）。
 */
export function PancakeTab() {
  const { options, secrets, adapter, mode, toast, reload } = useSettings();
  const savedMerchant = (options.WaffoPancakeMerchantID ?? '').trim();
  const savedReturn = options.WaffoPancakeReturnURL ?? '';
  const savedStore = options.WaffoPancakeStoreID ?? '';
  const savedProduct = options.WaffoPancakeProductID ?? '';
  const server = (options.ServerAddress ?? '').trim().replace(/\/+$/, '') || '<服务器地址>';
  const ids = { m: useId(), k: useId(), r: useId(), s: useId(), p: useId() };

  const [merchant, setMerchant] = useState(savedMerchant);
  const [key, setKey] = useState('');
  const [returnUrl, setReturnUrl] = useState(savedReturn);
  const [catalog, setCatalog] = useState<PancakeStore[] | null>(null);
  const [verifyErr, setVerifyErr] = useState('');
  const [busy, setBusy] = useState<'' | 'verify' | 'pair' | 'save'>('');
  const [store, setStore] = useState(savedStore);
  const [product, setProduct] = useState(savedProduct);
  const [askNoReturn, setAskNoReturn] = useState(false);
  const serial = useRef(0);

  const edited = merchant.trim() !== savedMerchant || key.trim().length > 0;
  /** 只在用户改了凭据时才发送；否则留空让后端使用已保存的凭据（私钥不会从 GET /api/option/ 回显） */
  const creds = (): PancakeCreds => (edited ? { merchantId: merchant.trim(), privateKey: key.trim() } : { merchantId: '', privateKey: '' });
  const credsReady = edited ? merchant.trim().length > 0 && key.trim().length > 0 : savedMerchant.length > 0;

  const verify = useCallback(
    async (c: PancakeCreds, preselect?: { store: string; product: string }) => {
      const my = ++serial.current;
      setBusy('verify');
      setVerifyErr('');
      try {
        const stores = await adapter.pancakeCatalog(c);
        if (my !== serial.current) return;
        setCatalog(stores);
        if (preselect) {
          setStore(preselect.store);
          setProduct(preselect.product);
        } else if (!stores.some((s) => s.onetimeProducts.some((p) => p.id === product))) {
          const first = stores.find((s) => s.onetimeProducts.length > 0);
          setStore(first?.id ?? '');
          setProduct(first?.onetimeProducts[0]?.id ?? '');
        }
      } catch (e) {
        if (my !== serial.current) return;
        setCatalog(null);
        setVerifyErr(errText(e, '凭据校验失败，请检查商户 ID 与 API 私钥'));
      } finally {
        if (my === serial.current) setBusy('');
      }
    },
    [adapter, product],
  );

  // 已保存过商户时，打开页面即用已保存凭据拉一次目录（演示模式下会如实失败）
  const didInit = useRef(false);
  useEffect(() => {
    if (didInit.current || !savedMerchant) return;
    didInit.current = true;
    void verify({ merchantId: '', privateKey: '' });
  }, [savedMerchant, verify]);

  const products = useMemo(() => catalog?.find((s) => s.id === store)?.onetimeProducts ?? [], [catalog, store]);

  const createPair = async () => {
    setAskNoReturn(false);
    setBusy('pair');
    const c = creds();
    try {
      const r = await adapter.pancakeCreatePair(c, returnUrl.trim().replace(/\/+$/, ''));
      toast(`已在 Pancake 创建店铺与商品：${r.store_id} / ${r.product_id}`, 'success');
      setBusy('');
      await verify(c, { store: r.store_id, product: r.product_id });
    } catch (e) {
      setBusy('');
      // 商品创建失败但店铺已建（orphan_store）：刷新目录并预选该店铺，便于重试或手选商品
      const detail = (e as SettingsApiError & { detail?: { orphan_store?: boolean; store_id?: string } }).detail;
      if (detail?.orphan_store && detail.store_id) await verify(c, { store: detail.store_id, product: '' });
      toast(`创建失败：${errText(e, '未知错误')}`, 'error');
    }
  };

  const save = async () => {
    if (!store || !product) {
      toast('请先选择或创建店铺与商品', 'warning');
      return;
    }
    setBusy('save');
    try {
      const r = await adapter.pancakeSave(creds(), returnUrl.trim().replace(/\/+$/, ''), store, product);
      toast(`Pancake 绑定已保存：店铺 ${r.store_id}，商品 ${r.product_id}`, 'success');
      setKey('');
      await reload();
    } catch (e) {
      toast(`保存失败：${errText(e, '未知错误')}`, 'error');
    } finally {
      setBusy('');
    }
  };

  const status = !credsReady
    ? '请先填写商户 ID 与 API 私钥。'
    : busy === 'verify'
      ? '正在校验凭据并读取店铺列表…'
      : catalog && catalog.length
        ? '可以新建一对店铺 + 商品，或从下方选择已有的；选好后点击「保存绑定」。'
        : catalog
          ? '该商户下还没有店铺。填写支付返回地址后点击「新建店铺 + 商品」。'
          : '凭据尚未校验。';

  return (
    <Card title="Waffo Pancake" desc="作为记录商户（MoR）代收全球付款，承担消费税、发票、退款与拒付等合规事务。">
      {mode === 'demo' ? (
        <Callout tone="warning" title="演示模式：不会连接 Waffo Pancake">
          校验凭据、新建店铺与保存绑定都会被拒绝并如实提示，不会生成任何可用的收款配置。
        </Callout>
      ) : null}
      <Callout tone="info" title="Webhook 配置">
        <ul className="kbq-s-list">
          <li>
            测试环境：<code className="kbq-s-mono">{server}/api/waffo-pancake/webhook/test</code>
          </li>
          <li>
            生产环境：<code className="kbq-s-mono">{server}/api/waffo-pancake/webhook/prod</code>
          </li>
          <li>分别填入 Pancake 控制台中「测试模式 / 生产模式」对应的 Webhook 位置，避免测试流量给生产账户加额度。</li>
          <li>
            配置地址：
            <a href={PANCAKE_DASHBOARD_URL} target="_blank" rel="noreferrer noopener">
              Waffo Pancake 控制台
            </a>
          </li>
        </ul>
      </Callout>

      <div className="kbq-s-grid kbq-s-grid--2">
        <Field label="商户 ID" htmlFor={ids.m} optKey="WaffoPancakeMerchantID">
          <input id={ids.m} className="kbq-s-input kbq-s-mono" placeholder="MER_xxx" autoComplete="off" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
        </Field>
        <Field
          label={
            <>
              API 私钥 {secrets.WaffoPancakePrivateKey === 'configured' ? <Badge tone="ok">已配置</Badge> : secrets.WaffoPancakePrivateKey === 'empty' ? <Badge>未配置</Badge> : <Badge>状态未知</Badge>}
            </>
          }
          htmlFor={ids.k}
          optKey="WaffoPancakePrivateKey"
          hint="只写，不回显；留空 = 保持原私钥。测试/生产环境由所填私钥决定。"
        >
          <textarea id={ids.k} className="kbq-s-textarea kbq-s-mono" rows={3} autoComplete="new-password" spellCheck={false} placeholder="留空则保持已保存的私钥" value={key} onChange={(e) => setKey(e.target.value)} />
        </Field>
      </div>
      <div className="kbq-s-row">
        <button type="button" className="kbq-s-btn" disabled={!credsReady || busy !== ''} onClick={() => void verify(creds())}>
          {busy === 'verify' ? '校验中…' : '校验凭据并读取目录'}
        </button>
        <span className="kbq-s-muted kbq-s-small" aria-live="polite">
          {status}
        </span>
      </div>
      {verifyErr ? (
        <Callout tone="danger" title="凭据校验失败">
          {verifyErr}
        </Callout>
      ) : null}

      <h3 className="kbq-s-card__title">绑定店铺与商品</h3>
      <p className="kbq-s-muted kbq-s-small">
        绑定的店铺是本站创建的所有 Pancake 商品（钱包充值与订阅套餐）的容器；绑定的商品用于钱包充值，每次结账按用户金额覆盖价格。订阅套餐使用各自的商品，在订阅管理中配置。
      </p>
      <Field label="支付返回地址" htmlFor={ids.r} optKey="WaffoPancakeReturnURL" hint="新建商品时作为 SuccessURL；留空会先确认。" wide>
        <input id={ids.r} className="kbq-s-input kbq-s-mono" type="url" placeholder="https://example.com/wallet" value={returnUrl} onChange={(e) => setReturnUrl(e.target.value)} />
      </Field>
      <div className="kbq-s-row">
        <button type="button" className="kbq-s-btn" disabled={!credsReady || busy !== ''} onClick={() => (returnUrl.trim() ? void createPair() : setAskNoReturn(true))}>
          {busy === 'pair' ? '创建中…' : '+ 新建店铺 + 商品'}
        </button>
      </div>
      {catalog && catalog.length ? (
        <div className="kbq-s-grid kbq-s-grid--2">
          <Field label="店铺" htmlFor={ids.s}>
            <select
              id={ids.s}
              className="kbq-s-select"
              value={store}
              onChange={(e) => {
                setStore(e.target.value);
                setProduct('');
              }}
            >
              <option value="">选择店铺</option>
              {catalog.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}（{s.id}）{s.prodEnabled ? '' : ' · 未开通生产'}
                </option>
              ))}
              {store && !catalog.some((s) => s.id === store) ? <option value={store}>{store}（目录中不存在）</option> : null}
            </select>
          </Field>
          <Field label="商品" htmlFor={ids.p}>
            <select id={ids.p} className="kbq-s-select" value={product} disabled={!store} onChange={(e) => setProduct(e.target.value)}>
              <option value="">选择商品</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}（{p.id}）
                </option>
              ))}
              {product && !products.some((p) => p.id === product) ? <option value={product}>{product}（目录中不存在）</option> : null}
            </select>
          </Field>
        </div>
      ) : null}
      <dl className="kbq-s-kv">
        <dt>已绑定店铺</dt>
        <dd className="kbq-s-mono">{savedStore || '未绑定'}</dd>
        <dt>已绑定商品</dt>
        <dd className="kbq-s-mono">{savedProduct || '未绑定'}</dd>
      </dl>
      <div className="kbq-s-row">
        <button type="button" className="kbq-s-btn kbq-s-btn--primary" disabled={!credsReady || !store || !product || busy !== ''} onClick={() => void save()}>
          {busy === 'save' ? '保存中…' : '保存绑定'}
        </button>
        <span className="kbq-s-muted kbq-s-small">通过 POST /api/option/waffo-pancake/save 一次写入，不受页面底部「保存设置」影响。</span>
      </div>
      <ConfirmDialog
        open={askNoReturn}
        title="支付返回地址为空"
        body={<p>新建的商品将没有 SuccessURL，用户付款后不会自动跳回本站。仍要创建吗？</p>}
        confirmLabel="仍然创建"
        onCancel={() => setAskNoReturn(false)}
        onConfirm={() => void createPair()}
      />
    </Card>
  );
}
