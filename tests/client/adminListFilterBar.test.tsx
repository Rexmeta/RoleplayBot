// @vitest-environment happy-dom
import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FileText, Globe2, UserRound } from 'lucide-react';
import {
  AdminListFilterBar,
  SectionMobileNav,
  SectionSidebar,
  type SectionDef,
} from '../../client/src/components/admin/contentEditor';

afterEach(cleanup);

describe('Section navigation count badges', () => {
  const sections: SectionDef[] = [
    { id: 'scenarios', label: '시나리오', description: 'desc', group: '훈련 콘텐츠', icon: FileText, count: 14 },
    { id: 'culture', label: 'Culture Map', description: 'desc', group: '훈련 콘텐츠', icon: Globe2, count: 0 },
    { id: 'personas', label: '페르소나', description: 'desc', group: '훈련 콘텐츠', icon: UserRound },
  ];

  it('renders numeric count badges (including 0) on desktop sidebar and mobile nav, omitting undefined', () => {
    render(
      <>
        <SectionSidebar sections={sections} active="scenarios" onSelect={() => {}} label="콘텐츠 섹션" />
        <SectionMobileNav sections={sections} active="scenarios" onSelect={() => {}} label="콘텐츠 모바일" />
      </>,
    );

    expect(screen.getByTestId('section-count-scenarios').textContent).toBe('14');
    expect(screen.getByTestId('section-count-culture').textContent).toBe('0');
    expect(screen.queryByTestId('section-count-personas')).toBeNull();

    expect(screen.getByTestId('section-count-mobile-scenarios').textContent).toBe('14');
    expect(screen.getByTestId('section-count-mobile-culture').textContent).toBe('0');
    expect(screen.queryByTestId('section-count-mobile-personas')).toBeNull();
  });
});

describe('AdminListFilterBar', () => {
  it('shows total count when idle, filtered count when searching, and resets search + filters', () => {
    const onSearchChange = vi.fn();
    const onStatusChange = vi.fn();

    const { rerender } = render(
      <AdminListFilterBar
        testId="demo-filter"
        search=""
        onSearchChange={onSearchChange}
        searchPlaceholder="항목 검색..."
        totalCount={20}
        filteredCount={20}
        filters={[
          {
            id: 'status',
            label: '상태',
            value: 'all',
            onChange: onStatusChange,
            options: [
              { value: 'all', label: '전체' },
              { value: 'active', label: '활성' },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByTestId('demo-filter-count').textContent).toContain('전체 20개');
    expect(screen.queryByTestId('demo-filter-reset')).toBeNull();

    fireEvent.change(screen.getByTestId('demo-filter-search'), { target: { value: '협상' } });
    expect(onSearchChange).toHaveBeenCalledWith('협상');

    rerender(
      <AdminListFilterBar
        testId="demo-filter"
        search="협상"
        onSearchChange={onSearchChange}
        searchPlaceholder="항목 검색..."
        totalCount={20}
        filteredCount={3}
        filters={[
          {
            id: 'status',
            label: '상태',
            value: 'active',
            onChange: onStatusChange,
            options: [
              { value: 'all', label: '전체' },
              { value: 'active', label: '활성' },
            ],
          },
        ]}
      />,
    );

    expect(screen.getByTestId('demo-filter-count').textContent).toContain('검색 결과 3 / 전체 20개');
    fireEvent.click(screen.getByTestId('demo-filter-reset'));
    expect(onSearchChange).toHaveBeenLastCalledWith('');
    expect(onStatusChange).toHaveBeenCalledWith('all');
  });
});
