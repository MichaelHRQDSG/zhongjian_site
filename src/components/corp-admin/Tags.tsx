'use client';

import { useMemo } from 'react';

import { chinaDateTimeText, tagColor, tagUsage } from '@/lib/corp-admin-metrics';
import type { CorpAdminDataset } from '@/types/corp-admin';
import { AdmBar, AdmCardTitle, AdmEmpty, admCard, admLinkBtn } from './ui';

export default function AdmTags({
  dataset,
  openDrawer,
}: {
  dataset: CorpAdminDataset;
  openDrawer: (key: string) => void;
}) {
  const usageList = useMemo(() => {
    const map = tagUsage(dataset.respondents);
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [dataset.respondents]);
  const maxUsage = usageList[0]?.[1] || 1;

  return (
    <div className="adm-grid-wide-alt">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={admCard}>
          <AdmCardTitle title="标注标签库" sub="由连心心理运营维护的企业专属标签分类（只读展示）" />
          {dataset.tagLibrary.length === 0 ? (
            <AdmEmpty text="当前企业暂未配置标注标签库" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {dataset.tagLibrary.map((group) => (
                <div key={group.name}>
                  <div style={{ fontSize: 12.5, color: group.color || '#1E4C9A', fontWeight: 600, marginBottom: 8 }}>
                    {group.name}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {group.tags.length > 0 ? (
                      group.tags.map((t) => (
                        <span
                          key={t}
                          style={{
                            fontSize: 12,
                            color: group.color || '#1E4C9A',
                            background: `${group.color || '#1E4C9A'}14`,
                            padding: '4px 10px',
                            borderRadius: 4,
                          }}
                        >
                          {t}
                        </span>
                      ))
                    ) : (
                      <span style={{ fontSize: 12, color: '#8B96A8' }}>暂无标签</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={admCard}>
          <AdmCardTitle title="标签覆盖分布" sub="当前带有该标签的员工人数统计" />
          {usageList.length === 0 ? (
            <AdmEmpty text="暂无员工被打上标签" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {usageList.slice(0, 15).map(([tag, count]) => {
                const col = tagColor(tag, dataset.tagLibrary);
                return (
                  <div key={tag} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <span style={{ width: 120, fontSize: 13, color: '#0F2E5F', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {tag}
                    </span>
                    <AdmBar value={count} max={maxUsage} color={col} height={7} />
                    <span style={{ width: 42, fontSize: 13, fontWeight: 600, color: '#0F2E5F', textAlign: 'right' }}>
                      {count} 人
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div style={admCard}>
        <AdmCardTitle title="最近标注动态" sub="最近 40 条记录，点击姓名可打开员工档案" />
        {dataset.recentAnnotations.length === 0 ? (
          <AdmEmpty text="暂无人工标注动态" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {dataset.recentAnnotations.map((a, i) => (
              <div
                key={a.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '8px 1fr',
                  gap: 12,
                  padding: '12px 0',
                  borderTop: i ? '1px solid #EEF1F5' : 'none',
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#1E4C9A', marginTop: 6 }} />
                <div>
                  <div style={{ fontSize: 13, color: '#0F2E5F' }}>
                    <b>{a.operatorName || '连心心理运营'}</b> 为{' '}
                    <button
                      type="button"
                      onClick={() => openDrawer(a.respondentKey)}
                      style={{ ...admLinkBtn, fontWeight: 600 }}
                    >
                      {a.respondentName || '员工'}
                    </button>{' '}
                    标注
                  </div>
                  {a.tags.length > 0 && (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                      {a.tags.map((t) => {
                        const col = tagColor(t, dataset.tagLibrary);
                        return (
                          <span
                            key={t}
                            style={{
                              fontSize: 11,
                              color: col,
                              background: `${col}14`,
                              padding: '2px 7px',
                              borderRadius: 3,
                            }}
                          >
                            {t}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  {a.note && (
                    <div style={{ fontSize: 12, color: '#4A5A78', marginTop: 6, lineHeight: 1.65 }}>{a.note}</div>
                  )}
                  <div style={{ fontSize: 11.5, color: '#8B96A8', marginTop: 6 }}>
                    {chinaDateTimeText(a.createdAt)}
                    {a.source ? ` · 来源：${a.source}` : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
