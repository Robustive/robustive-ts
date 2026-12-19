export interface IActor<User, Kind extends string = string> {
    /**
     * The kind of the actor, looked up in the `static authorizations` of a scenario (see docs/SPEC.md D-22).
     * The library trusts this string: create actors only in your own code, never from untrusted input.
     */
    readonly kind: Kind;
    user: User | null;

    /**
     * Determine if the actor can access a page
     * @param pageId 
     * @returns 
     */
    canAccessPage?(pageId: string): boolean
}

export abstract class AbstractActor<User, Kind extends string = string> implements IActor<User, Kind> {
    abstract readonly kind: Kind;
    user: User | null;
    constructor(user: User | null = null) {
        this.user = user;
    }
}
