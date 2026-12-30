import {TestBed} from '@angular/core/testing';

import {BookCoverComponent, coverColor} from './book-cover.component';

describe('BookCoverComponent', () => {
    it.each([
        [0, 1],
        [1, 2],
        [5, 6],
        [6, 1],
        [13, 2],
        [-1, 2],
        [2.9, 3],
        [Number.NaN, 1],
    ])('gives the book %s the colour %s, the same one every time', (bookId, color) => {
        expect(coverColor(bookId)).toBe(color);
        expect(coverColor(bookId)).toBe(color);
    });

    it('draws the title and the author on the colour it is given, and hides them from the screen reader', async () => {
        const fixture = TestBed.createComponent(BookCoverComponent);
        fixture.componentRef.setInput('title', 'Rayuela');
        fixture.componentRef.setInput('author', 'Julio Cortázar');
        fixture.componentRef.setInput('color', 4);
        await fixture.whenStable();

        const cover: HTMLElement = fixture.nativeElement.querySelector('.cover');

        expect(cover.classList).toContain('cover--4');
        expect(cover.textContent).toContain('Rayuela');
        expect(cover.textContent).toContain('Julio Cortázar');
        expect(cover.getAttribute('aria-hidden')).toBe('true');
    });

    it('is the narrow one in a list, which leaves the author to the text beside it', async () => {
        const fixture = TestBed.createComponent(BookCoverComponent);
        fixture.componentRef.setInput('title', 'Rayuela');
        fixture.componentRef.setInput('author', 'Julio Cortázar');
        fixture.componentRef.setInput('color', 2);
        fixture.componentRef.setInput('small', true);
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('.cover').classList).toContain('cover--small');
    });

    it('is the big one on the page of a book, and is not on a card or in a list', async () => {
        const fixture = TestBed.createComponent(BookCoverComponent);
        fixture.componentRef.setInput('title', 'Rayuela');
        fixture.componentRef.setInput('author', 'Julio Cortázar');
        fixture.componentRef.setInput('color', 2);
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('.cover').classList).not.toContain('cover--large');

        fixture.componentRef.setInput('large', true);
        await fixture.whenStable();

        expect(fixture.nativeElement.querySelector('.cover').classList).toContain('cover--large');
    });
});
