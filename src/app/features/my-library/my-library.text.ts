import {TranslateService} from '@ngx-translate/core';

import {Days} from './my-library.format';
import {WriteResult} from './my-library.state';

/** Where the words of the cabinet are in the files of the languages. */
export const WORDS = 'PAGES.MY_LIBRARY';

/** The key of a code of the server in a group of the words: `reader-blocked` is `READER_BLOCKED`. */
export const codeKey = (group: string, code: string): string => `${WORDS}.${group}.${code.replace(/-/g, '_').toUpperCase()}`;

/** The key of the reason a code of the server stands for, written as the end of a sentence. */
export const whyKey = (code: string): string => codeKey('WHY', code);

/** How the end of a write is told to the reader. */
export interface ResultText {
    text: string;
    /** A refusal or a failure: it is told at once and not as a calm report. */
    bad: boolean;
    /** A reservation that was made: the reader may want to see it among the others. */
    toMine: boolean;
}

/**
 * The words that tell how a write ended: the strip of results says them, and the message of the app when the page that
 * started the write has been left.
 */
export function resultText(result: WriteResult, translate: TranslateService, days: Days): ResultText {
    const {title} = result.book;
    const say = (key: string, params: Record<string, unknown> = {}): string =>
        translate.instant(`${WORDS}.RESULT.${key}`, {title, ...params});
    const reason = (code: string): string => translate.instant(whyKey(code));
    const bad = (text: string): ResultText => ({text, bad: true, toMine: false});
    const good = (text: string, toMine = false): ResultText => ({text, bad: false, toMine});

    switch (result.action) {
        case 'renew': {
            const {outcome} = result;

            switch (outcome.kind) {
                case 'done':
                    return good(say('RENEWED', {date: days.full(outcome.value.dueDate)}));
                case 'refused':
                    return bad(say('NOT_RENEWED', {reason: reason(outcome.code)}));
                case 'gone':
                    return bad(say('RENEW_GONE'));
                case 'no-answer':
                    return bad(say('RENEW_NO_ANSWER'));
                default:
                    return bad(translate.instant(outcome.key));
            }

        }

        case 'reserve': {
            const {outcome} = result;

            switch (outcome.kind) {
                case 'done': {
                    const {value, again} = outcome;
                    const kind = value.status === 'READY' ? 'READY' : 'QUEUE';
                    const params = {date: value.readyUntil ? days.full(value.readyUntil) : '', place: value.queuePlace};

                    return good(say(`${again ? 'ALREADY' : 'RESERVED'}_${kind}`, params), true);
                }
                case 'refused':
                    return bad(say('NOT_RESERVED', {reason: reason(outcome.code)}));
                case 'gone':
                    return bad(say('RESERVE_GONE'));
                case 'no-answer':
                    return bad(say('RESERVE_NO_ANSWER'));
                default:
                    return bad(translate.instant(outcome.key));
            }

        }

        case 'cancel': {
            const {outcome} = result;

            switch (outcome.kind) {
                case 'done':
                    return good(say('CANCELLED'));
                case 'refused':
                    return bad(translate.instant(`${WORDS}.CANCEL.CLOSED`));
                case 'gone':
                    return bad(translate.instant(`${WORDS}.CANCEL.GONE`));
                case 'no-answer':
                    return bad(translate.instant(`${WORDS}.CANCEL.NO_ANSWER`));
                case 'failed':
                    return bad(translate.instant(outcome.key));
            }
        }
    }
}

/**
 * Whether the strip of results tells how a write ended. A cancel that was not made is told by its own window, which is
 * still open when the answer comes: the strip stays quiet.
 */
export const toldByStrip = (result: WriteResult): boolean => result.action !== 'cancel' || result.outcome.kind === 'done';
