/** Demo data of the start page. Titles and authors are data and are not translated. */

export type CategoryId = 'NOVEL' | 'CLASSICS' | 'FANTASY' | 'POETRY' | 'SCIENCE' | 'CHILDREN' | 'HISTORY';

export interface LandingCategory {
    id: CategoryId;
    /** Name of the icon in the `pi` set. */
    icon: string;
}

export interface LandingBook {
    title: string;
    author: string;
    category: CategoryId;
    available: boolean;
    /** Number of the cover colour in the theme. */
    cover: 1 | 2 | 3 | 4 | 5 | 6;
}

export const LANDING_CATEGORIES: LandingCategory[] = [
    {id: 'NOVEL', icon: 'book'},
    {id: 'CLASSICS', icon: 'building-columns'},
    {id: 'FANTASY', icon: 'sparkles'},
    {id: 'POETRY', icon: 'pencil'},
    {id: 'SCIENCE', icon: 'lightbulb'},
    {id: 'CHILDREN', icon: 'face-smile'},
    {id: 'HISTORY', icon: 'hourglass'},
];

export const LANDING_BOOKS: LandingBook[] = [
    {title: 'Cien años de soledad', author: 'Gabriel García Márquez', category: 'NOVEL', available: true, cover: 1},
    {title: 'Don Quijote de la Mancha', author: 'Miguel de Cervantes', category: 'CLASSICS', available: false, cover: 2},
    {title: 'Ficciones', author: 'Jorge Luis Borges', category: 'FANTASY', available: true, cover: 3},
    {title: 'La casa de los espíritus', author: 'Isabel Allende', category: 'NOVEL', available: true, cover: 5},
    {title: 'Veinte poemas de amor y una canción desesperada', author: 'Pablo Neruda', category: 'POETRY', available: true, cover: 4},
    {title: 'El principito', author: 'Antoine de Saint-Exupéry', category: 'CHILDREN', available: false, cover: 6},
    {title: 'Rayuela', author: 'Julio Cortázar', category: 'NOVEL', available: false, cover: 2},
    {title: 'Pedro Páramo', author: 'Juan Rulfo', category: 'CLASSICS', available: true, cover: 5},
    {title: 'Las venas abiertas de América Latina', author: 'Eduardo Galeano', category: 'HISTORY', available: true, cover: 3},
    {title: 'El Aleph', author: 'Jorge Luis Borges', category: 'FANTASY', available: false, cover: 4},
];
